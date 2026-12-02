import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {changesOf, totalOf} from './changes';

let seq = 0;

function event(type: string, data: unknown): SessionEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId: 'own',
    seq,
    createdAt: new Date(Date.UTC(2026, 10, 30, 14, 0, seq)),
    type,
    data,
    workItemId: 'item-1',
  };
}

const ROOT = 'W:\\worktrees\\TUK-12';

/**
 * The update Claude Code's adapter sends once an Edit of `path` is done: one
 * diff and one location per changed region, and the tool's own response with
 * where each region starts, before and after. Its first region adds a line,
 * so the second starts a line later after.
 */
function finished(path: string) {
  return {
    sessionUpdate: 'tool_call_update',
    toolCallId: 't1',
    _meta: {
      claudeCode: {
        toolName: 'Edit',
        toolResponse: {
          filePath: path,
          structuredPatch: [
            {oldStart: 10, oldLines: 3, newStart: 10, newLines: 4},
            {oldStart: 40, oldLines: 2, newStart: 41, newLines: 3},
          ],
        },
      },
    },
    locations: [
      {path, line: 10},
      {path, line: 41},
    ],
    content: [
      {type: 'diff', path, oldText: 'a\nb\nc', newText: 'a\nB\nB2\nc'},
      {type: 'diff', path, oldText: 'x\nz', newText: 'x\nY\nz'},
    ],
  };
}

describe('changesOf', () => {
  it('gives each file an edit changed, from the worktree, with its counts and a hunk per edit', () => {
    const files = changesOf(
      [
        event('tool_call', {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'pending',
          locations: [{path: `${ROOT}\\src\\google-client.ts`, line: 84}],
          content: [
            {
              type: 'diff',
              path: `${ROOT}\\src\\google-client.ts`,
              oldText: 'a\nb\nc',
              newText: 'a\nB\nc\nd',
            },
          ],
        }),
        event('tool_call', {
          sessionUpdate: 'tool_call',
          toolCallId: 't2',
          title: 'Write index.ts',
          kind: 'edit',
          status: 'pending',
          content: [
            {
              type: 'diff',
              path: `${ROOT}\\src\\index.ts`,
              oldText: null,
              newText: 'export {}',
            },
          ],
        }),
      ],
      ROOT,
    );

    expect(files).toEqual([
      {
        path: 'src/google-client.ts',
        added: 2,
        removed: 1,
        hunks: [
          {
            header: '@@ -84,3 +84,4 @@',
            lines: [
              {kind: 'context', text: 'a'},
              {kind: 'remove', text: 'b'},
              {kind: 'add', text: 'B'},
              {kind: 'context', text: 'c'},
              {kind: 'add', text: 'd'},
            ],
          },
        ],
      },
      {
        path: 'src/index.ts',
        added: 1,
        removed: 0,
        hunks: [
          {
            header: '@@ -0,0 +1,1 @@',
            lines: [{kind: 'add', text: 'export {}'}],
          },
        ],
      },
    ]);
    expect(totalOf(files)).toEqual({added: 3, removed: 1});
  });

  it('takes a tool call’s latest diff of a file, and adds up a file’s edits across calls', () => {
    const path = `${ROOT}\\src\\a.ts`;
    const files = changesOf(
      [
        event('tool_call', {
          toolCallId: 't1',
          kind: 'edit',
          content: [{type: 'diff', path, oldText: 'x', newText: 'y'}],
        }),
        event('tool_update', {
          toolCallId: 't1',
          status: 'completed',
          content: [{type: 'diff', path, oldText: 'x', newText: 'z'}],
        }),
        event('tool_call', {
          toolCallId: 't2',
          kind: 'edit',
          content: [{type: 'diff', path, oldText: 'q', newText: 'q\nr'}],
        }),
      ],
      ROOT,
    );

    expect(files).toEqual([
      {
        path: 'src/a.ts',
        added: 2,
        removed: 1,
        hunks: [
          {
            header: '@@ edit 1 @@',
            lines: [
              {kind: 'remove', text: 'x'},
              {kind: 'add', text: 'z'},
            ],
          },
          {
            header: '@@ edit 2 @@',
            lines: [
              {kind: 'context', text: 'q'},
              {kind: 'add', text: 'r'},
            ],
          },
        ],
      },
    ]);
  });

  it('numbers each region of a finished edit where it starts, before and after, keeping every region', () => {
    const path = `${ROOT}\\src\\client.ts`;
    const files = changesOf(
      [
        // As Claude Code's adapter sends an Edit: first what it asked for,
        event('tool_call', {
          toolCallId: 't1',
          kind: 'edit',
          status: 'pending',
          locations: [{path}],
          content: [{type: 'diff', path, oldText: 'b', newText: 'B\nB2'}],
        }),
        // then, once done, one diff per region with where each starts.
        event('tool_update', finished(path)),
        event('tool_update', {toolCallId: 't1', status: 'completed'}),
      ],
      ROOT,
    );

    expect(files).toEqual([
      {
        path: 'src/client.ts',
        added: 3,
        removed: 1,
        hunks: [
          {
            header: '@@ -10,3 +10,4 @@',
            lines: [
              {kind: 'context', text: 'a'},
              {kind: 'remove', text: 'b'},
              {kind: 'add', text: 'B'},
              {kind: 'add', text: 'B2'},
              {kind: 'context', text: 'c'},
            ],
          },
          {
            header: '@@ -40,2 +41,3 @@',
            lines: [
              {kind: 'context', text: 'x'},
              {kind: 'add', text: 'Y'},
              {kind: 'context', text: 'z'},
            ],
          },
        ],
      },
    ]);
  });

  it('numbers each region from its location alone when the tool’s own response isn’t passed on', () => {
    const path = `${ROOT}\\src\\client.ts`;
    const {_meta: _, ...bare} = finished(path);
    const [file] = changesOf([event('tool_update', bare)], ROOT);

    expect(file?.hunks.map(h => h.header)).toEqual([
      '@@ -10,3 +10,4 @@',
      '@@ -41,2 +41,3 @@',
    ]);
  });

  it('keeps the line an edit was given when a later update says none', () => {
    const path = `${ROOT}\\src\\a.ts`;
    const [file] = changesOf(
      [
        event('tool_call', {
          toolCallId: 't1',
          locations: [{path, line: 84}],
          content: [{type: 'diff', path, oldText: 'x', newText: 'y'}],
        }),
        event('tool_update', {
          toolCallId: 't1',
          content: [{type: 'diff', path, oldText: 'x', newText: 'z'}],
        }),
      ],
      ROOT,
    );

    expect(file?.hunks.map(h => h.header)).toEqual(['@@ -84,1 +84,1 @@']);
  });

  it('leaves out an edit that failed, as it changed nothing', () => {
    expect(
      changesOf([
        event('tool_call', {
          toolCallId: 't1',
          kind: 'edit',
          content: [{type: 'diff', path: '/a.ts', oldText: 'x', newText: 'y'}],
        }),
        event('tool_update', {toolCallId: 't1', status: 'failed'}),
      ]),
    ).toEqual([]);
  });

  it('leaves out what isn’t a diff, and an edit that changed nothing', () => {
    expect(
      changesOf([
        event('tool_call', {
          toolCallId: 't1',
          kind: 'execute',
          content: [{type: 'content', content: {type: 'text', text: 'ok'}}],
        }),
        event('tool_call', {
          toolCallId: 't2',
          kind: 'edit',
          content: [
            {type: 'diff', path: '/a.ts', oldText: 'same', newText: 'same'},
          ],
        }),
        event('message', {text: 'Done'}),
      ]),
    ).toEqual([]);
  });

  it('keeps a path outside the worktree whole', () => {
    const [file] = changesOf(
      [
        event('tool_call', {
          toolCallId: 't1',
          content: [
            {
              type: 'diff',
              path: 'W:\\docs\\notes.md',
              oldText: null,
              newText: 'hi',
            },
          ],
        }),
      ],
      ROOT,
    );

    expect(file?.path).toBe('W:/docs/notes.md');
  });
});
