import {describe, expect, it} from 'vite-plus/test';
import {wordsText} from './call-words';
import {ownDetail, ownIcon, ownWords, ownWordsFor} from './own-tools';

const said = (...call: Parameters<typeof ownWords>) =>
  wordsText(ownWords(...call));

describe('ownWords', () => {
  it('says what a tool of tukod’s did, with what it did it to', () => {
    expect(said('get_board', {})).toBe('Read the board');
    expect(said('add_label', {name: 'auth'})).toBe('Added label auth');
    expect(said('set_fact', {key: 'command.serve', value: 'pnpm dev'})).toBe(
      'Set fact command.serve',
    );
    expect(said('get_task', {task: 'TUK-12'})).toBe('Read TUK-12');
    expect(said('move_task', {task: 'TUK-12', to: 'Review'})).toBe(
      'Moved TUK-12 to Review',
    );
    expect(said('finish_work_item', {number: 2, outcome: 'Done.'})).toBe(
      'Finished W2',
    );
    expect(said('set_test_result', {number: 3, status: 'failed'})).toBe(
      'Marked T3 failed',
    );
    expect(said('update_test_case', {number: 2, item: 1})).toBe(
      'Changed T2 of W1',
    );
    expect(said('rename_label', {name: 'auth', newName: 'login'})).toBe(
      'Renamed label auth to login',
    );
  });

  it('still reads as words before its input has come, or without it', () => {
    expect(said('add_label', {})).toBe('Added a label');
    // As a chat from before labels were called that has it.
    expect(said('remove_tag', {name: 'auth'})).toBe('Removed label auth');
    expect(said('get_task', {})).toBe('Read the task');
    expect(said('finish_work_item', {outcome: 'Done.'})).toBe(
      'Finished its work item',
    );
    expect(said('move_task', {to: 'Review'})).toBe('Moved the task to Review');
  });

  it('sets what it did it to apart from how it begins', () => {
    expect(ownWords('add_label', {name: 'auth'})).toEqual({
      verb: 'Added label',
      target: 'auth',
    });
    expect(ownWords('get_task', {task: 'TUK-12'})).toEqual({
      verb: 'Read',
      ref: 'TUK-12',
    });
    expect(ownWords('set_test_result', {number: 1, status: 'passed'})).toEqual({
      verb: 'Marked',
      ref: 'T1',
      target: 'passed',
      ended: 'passed',
    });
    expect(ownWords('update_node', {workflow: 'Plan, build'})).toEqual({
      verb: 'Changed a step in',
      target: 'Plan, build',
    });
    expect(
      ownWords('add_file_version', {path: 'keys/a.pem', name: 'UAT'}),
    ).toEqual({verb: 'Added version', target: 'UAT', about: 'of keys/a.pem'});
  });

  it('says a tool it doesn’t know by its name', () => {
    expect(said('polish_task', {})).toBe('Used polish task');
  });
});

describe('ownWordsFor', () => {
  const each = (tool: string, ...inputs: Array<Record<string, unknown>>) =>
    wordsText(
      ownWordsFor(
        tool,
        inputs.map(input => ownWords(tool, input)),
      ),
    );

  it('counts the things several calls in a row did', () => {
    expect(each('add_label', {name: 'auth'}, {name: 'db'}, {})).toBe(
      'Added 3 labels',
    );
    expect(each('add_wire', {}, {})).toBe('Added 2 lines');
    expect(each('get_task', {task: 'TUK-1'}, {task: 'TUK-2'})).toBe(
      'Read 2 tasks',
    );
  });

  it('counts the times when it was the same thing each time', () => {
    expect(each('get_board', {}, {})).toBe('Read the board 2 times');
    expect(each('get_task', {task: 'TUK-1'}, {task: 'TUK-1'})).toBe(
      'Read TUK-1 2 times',
    );
  });
});

describe('ownIcon', () => {
  it('stands for what the tool does, or for any tool when it isn’t known', () => {
    expect(
      ['get_task', 'add_label', 'update_node', 'move_task', 'polish_task'].map(
        ownIcon,
      ),
    ).toEqual(['see', 'add', 'change', 'move', 'tool']);
  });
});

describe('ownDetail', () => {
  it('is what the agent wrote with it, not the answer meant for the agent', () => {
    expect(
      ownDetail(
        'add_work_item',
        {title: 'The client', description: ' Sends people on. '},
        'Added W2.',
      ),
    ).toBe('Sends people on.');
    expect(
      ownDetail('update_node', {config: {text: 'Build it.'}}, 'Changed 2b3.'),
    ).toBe('Build it.');
    expect(ownDetail('add_label', {name: 'auth'}, '{"id":"f5"}')).toBe('');
    expect(ownDetail('set_test_result', {number: 1}, 'Done.')).toBe('');
  });

  it('names each part when the agent wrote several', () => {
    expect(
      ownDetail(
        'update_work_item',
        {title: 'One', description: 'Two'},
        'Done.',
      ),
    ).toBe('**Title**\n\nOne\n\n**Description**\n\nTwo');
  });

  it('shows a task’s scope as a table', () => {
    expect(
      ownDetail(
        'update_task',
        {
          scope: [
            {scope: 'api', module: 'auth/', changes: 'A | B', impact: 'low'},
            {scope: 'web', module: 'db/', changes: 'C', impact: 'high'},
          ],
          left_out: 'The terminal',
        },
        'Done.',
      ),
    ).toBe(
      [
        '**Scope**',
        '',
        '| Scope | Module | Changes | Impact |',
        '| --- | --- | --- | --- |',
        '| api | auth/ | A \\| B | low |',
        '| web | db/ | C | high |',
        '',
        '**Left out**',
        '',
        'The terminal',
      ].join('\n'),
    );
  });

  it('is what it gave when it reads something', () => {
    expect(ownDetail('list_tasks', {}, '- TUK-1: Auth')).toBe('- TUK-1: Auth');
  });
});
