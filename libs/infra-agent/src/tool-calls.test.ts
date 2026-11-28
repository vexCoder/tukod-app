import {describe, expect, it} from 'vite-plus/test';
import {ToolCalls} from './tool-calls';

const byTitle = (call: {title: string}) => call.title || null;

describe('ToolCalls', () => {
  it('starts a call with defaults for what the agent left out', () => {
    const calls = new ToolCalls(byTitle);

    expect(calls.apply({toolCallId: 'c1'}).call).toEqual({
      id: 'c1',
      name: null,
      kind: 'other',
      title: '',
      status: 'pending',
      files: [],
      changes: [],
      command: null,
      output: '',
      input: null,
      rawOutput: null,
    });
  });

  it('replaces fields an update sends, and keeps the ones it leaves out or nulls', () => {
    const calls = new ToolCalls(byTitle);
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
    const calls = new ToolCalls(byTitle);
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
    const calls = new ToolCalls(byTitle);

    const {call} = calls.apply({
      toolCallId: 'c1',
      locations: [{path: '/a.txt', line: 3}, {path: '/b.txt'}],
      content: [{type: 'diff', path: '/a.txt', oldText: null, newText: '1'}],
    });

    expect(call.files).toEqual(['/a.txt', '/b.txt']);
  });

  it('takes the output from the latest text content only', () => {
    const calls = new ToolCalls(byTitle);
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
    const calls = new ToolCalls(({input}) =>
      typeof input === 'object' && input !== null && 'cmd' in input
        ? String(input.cmd)
        : null,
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
    const calls = new ToolCalls(byTitle);
    calls.apply({toolCallId: 'c1', title: 'Read'});

    expect(calls.apply({toolCallId: 'c1'}).changed).toBe(false);
    expect(calls.apply({toolCallId: 'c1', status: 'completed'}).changed).toBe(
      true,
    );
  });

  it('keeps calls apart by id', () => {
    const calls = new ToolCalls(byTitle);
    calls.apply({toolCallId: 'c1', title: 'One'});

    expect(calls.apply({toolCallId: 'c2'}).call.title).toBe('');
  });
});
