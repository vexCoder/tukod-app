import {describe, expect, it} from 'vite-plus/test';
import {readToolCall, ToolCalls, type ToolWays} from './tool-calls';

/** An agent that words its calls the plain way, unless told. */
const ways = (own: Partial<ToolWays> = {}): ToolWays => ({
  commandOf: call => call.title || null,
  toolNameOf: (server, tool) => `${server}/${tool}`,
  toolOf: update => update.name ?? null,
  descriptionOf: () => null,
  deedOf: () => null,
  fileOf: () => null,
  outputOf: ({text}) => text,
  ...own,
});

describe('ToolCalls', () => {
  it('starts a call with defaults for what the agent left out', () => {
    const calls = new ToolCalls(ways());

    expect(calls.apply({toolCallId: 'c1'}).call).toEqual({
      id: 'c1',
      name: null,
      kind: 'other',
      title: '',
      status: 'pending',
      files: [],
      changes: [],
      command: null,
      description: null,
      output: '',
      input: null,
      rawOutput: null,
    });
  });

  it('replaces fields an update sends, and keeps the ones it leaves out or nulls', () => {
    const calls = new ToolCalls(ways());
    calls.apply({
      toolCallId: 'c1',
      name: 'Write',
      title: 'Preparing file…',
      kind: 'edit',
      status: 'pending',
    });

    const {call} = calls.apply({
      toolCallId: 'c1',
      title: 'Write hello.txt',
      status: null,
      kind: null,
    });

    expect(call).toMatchObject({
      name: 'Write',
      title: 'Write hello.txt',
      kind: 'edit',
      status: 'pending',
    });
  });

  it('adds file changes up across updates, keeping the latest per file', () => {
    const calls = new ToolCalls(ways());
    calls.apply({
      toolCallId: 'c1',
      content: [{type: 'diff', path: '/a.txt', oldText: null, newText: '1'}],
    });
    calls.apply({
      toolCallId: 'c1',
      content: [{type: 'diff', path: '/b.txt', oldText: 'x', newText: 'y'}],
    });
    calls.apply({
      toolCallId: 'c1',
      content: [{type: 'diff', path: '/a.txt', oldText: null, newText: '2'}],
    });

    const {call} = calls.apply({
      toolCallId: 'c1',
      content: [{type: 'content', content: {type: 'text', text: 'Done'}}],
    });

    expect(call.changes).toEqual([
      {path: '/a.txt', oldText: null, newText: '2'},
      {path: '/b.txt', oldText: 'x', newText: 'y'},
    ]);
  });

  it('lists each file once, from locations and changes', () => {
    const calls = new ToolCalls(ways());

    const {call} = calls.apply({
      toolCallId: 'c1',
      locations: [{path: '/a.txt', line: 3}, {path: '/b.txt'}],
      content: [{type: 'diff', path: '/a.txt', oldText: null, newText: '1'}],
    });

    expect(call.files).toEqual(['/a.txt', '/b.txt']);
  });

  it('takes the output from the latest text content only', () => {
    const calls = new ToolCalls(ways());
    calls.apply({
      toolCallId: 'c1',
      content: [{type: 'content', content: {type: 'text', text: 'old'}}],
    });

    const {call} = calls.apply({
      toolCallId: 'c1',
      content: [
        {type: 'content', content: {type: 'text', text: 'line 1'}},
        {type: 'diff', path: '/a.txt', oldText: null, newText: 'x'},
        {type: 'content', content: {type: 'text', text: 'line 2'}},
      ],
    });

    expect(call.output).toBe('line 1\nline 2');
  });

  it('reads the command only for execute calls, through the given reader', () => {
    const calls = new ToolCalls(
      ways({
        commandOf: ({input}) =>
          typeof input === 'object' && input !== null && 'cmd' in input
            ? String(input.cmd)
            : null,
      }),
    );

    const run = calls.apply({
      toolCallId: 'run',
      kind: 'execute',
      rawInput: {cmd: 'ls'},
    });
    const edit = calls.apply({
      toolCallId: 'edit',
      kind: 'edit',
      rawInput: {cmd: 'ls'},
    });

    expect(run.call.command).toBe('ls');
    expect(edit.call.command).toBeNull();
  });

  it('says whether an update changed anything', () => {
    const calls = new ToolCalls(ways());
    calls.apply({toolCallId: 'c1', title: 'Read'});

    expect(calls.apply({toolCallId: 'c1'}).changed).toBe(false);
    expect(calls.apply({toolCallId: 'c1', status: 'completed'}).changed).toBe(
      true,
    );
  });

  it('keeps calls apart by id', () => {
    const calls = new ToolCalls(ways());
    calls.apply({toolCallId: 'c1', title: 'One'});

    expect(calls.apply({toolCallId: 'c2'}).call.title).toBe('');
  });

  it('keeps what the agent said a call does, and its output out of its wrapping', () => {
    const calls = new ToolCalls(
      ways({
        descriptionOf: ({input}) => (input === null ? null : 'Run the tests'),
        outputOf: ({text, ended}) => (ended ? text.slice(1, -1) : ''),
      }),
    );
    calls.apply({toolCallId: 'c1', rawInput: {cmd: 'npm test'}});

    const {call} = calls.apply({
      toolCallId: 'c1',
      status: 'completed',
      content: [{type: 'content', content: {type: 'text', text: '<ok>'}}],
    });

    expect(call).toMatchObject({description: 'Run the tests', output: 'ok'});
  });
});

describe('readToolCall', () => {
  it('says only what the update itself does', () => {
    expect(
      readToolCall({toolCallId: 'c1', status: 'completed'}, ways()),
    ).toEqual({});
    expect(
      readToolCall({toolCallId: 'c1', kind: 'execute', title: 'ls'}, ways()),
    ).toEqual({command: 'ls'});
    expect(
      readToolCall(
        {toolCallId: 'c1', kind: 'read', title: 'Read a.ts'},
        ways(),
      ),
    ).toEqual({});
  });

  it('says the command of an update that leaves its kind out, as the call began without it', () => {
    const reads = ways({
      commandOf: ({title, input}) =>
        (input as {command?: string} | null)?.command ?? (title || null),
    });

    expect(
      readToolCall(
        {
          toolCallId: 'c1',
          kind: 'execute',
          title: 'Terminal',
          rawInput: {},
        },
        reads,
      ),
    ).toEqual({command: 'Terminal'});
    expect(
      readToolCall({toolCallId: 'c1', rawInput: {command: 'ls'}}, reads),
    ).toEqual({command: 'ls'});
  });

  it("tells tukod's own tools from another server's, whatever the agent calls them", () => {
    const own = (name: string) =>
      readToolCall({toolCallId: 'c1', name}, ways());

    expect(own('tukod/get_board')).toEqual({ownTool: 'get_board'});
    expect(own('linear/get_board')).toEqual({});
  });

  it('asks the agent for the description and the output, saying if the call has ended', () => {
    const asked: unknown[] = [];
    const heard = ways({
      toolOf: () => 'Shell',
      descriptionOf: call => {
        asked.push(call);
        return 'List the files';
      },
      outputOf: call => {
        asked.push(call);
        return 'a.ts';
      },
    });

    expect(
      readToolCall(
        {
          toolCallId: 'c1',
          status: 'failed',
          rawInput: {cmd: 'ls'},
          content: [{type: 'content', content: {type: 'text', text: '|a.ts|'}}],
        },
        heard,
      ),
    ).toEqual({description: 'List the files', output: 'a.ts'});
    expect(asked).toEqual([
      {tool: 'Shell', input: {cmd: 'ls'}},
      {tool: 'Shell', text: '|a.ts|', ended: true, failed: true},
    ]);
  });

  it('asks the agent what the call does and what it read, but never of a tool of tukod’s', () => {
    const file = {path: 'a.ts', text: 'let a;', from: 3, part: true};
    const told = ways({
      deedOf: ({tool}) => ({act: 'use_app', to: tool ?? ''}),
      fileOf: ({tool}) => (tool === 'Read' ? file : null),
    });

    expect(readToolCall({toolCallId: 'c1', name: 'Read'}, told)).toEqual({
      deed: {act: 'use_app', to: 'Read'},
      file,
    });
    expect(
      readToolCall({toolCallId: 'c1', name: 'tukod/get_board'}, told),
    ).toEqual({ownTool: 'get_board'});
  });
});
