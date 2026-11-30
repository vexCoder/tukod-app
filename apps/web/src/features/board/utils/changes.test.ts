import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {changesOf, diffLines, totalOf} from './changes';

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
  };
}

const ROOT = 'W:\\worktrees\\TUK-12';

describe('diffLines', () => {
  it('keeps what both have, and removes and adds the rest in order', () => {
    expect(
      diffLines(
        "  const body = {\n    grant_type: 'refresh',\n  };\n",
        "  const body = {\n    grant_type: 'refresh_token',\n    refresh_token: token.refresh,\n  };\n",
      ),
    ).toEqual([
      {kind: 'context', text: '  const body = {'},
      {kind: 'remove', text: "    grant_type: 'refresh',"},
      {kind: 'add', text: "    grant_type: 'refresh_token',"},
      {kind: 'add', text: '    refresh_token: token.refresh,'},
      {kind: 'context', text: '  };'},
    ]);
  });

  it('adds every line of a new file', () => {
    expect(diffLines('', 'a\nb')).toEqual([
      {kind: 'add', text: 'a'},
      {kind: 'add', text: 'b'},
    ]);
  });
});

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
          {header: '@@ new file @@', lines: [{kind: 'add', text: 'export {}'}]},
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
