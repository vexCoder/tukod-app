import {describe, expect, it} from 'vite-plus/test';
import {agent, column, node, TYPES, workflow} from '../testing/fixtures';
import {plainOf, stepName, summaryOf} from './summary';

const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [agent('build', {name: 'Build'})],
});

const line = (type: string, config: Record<string, unknown> = {}) =>
  summaryOf(node('n', type, config), whole, TYPES);

describe('summaryOf', () => {
  it('says which column Start watches, the first not started when none is picked', () => {
    expect(line('start', {columnId: 'doing'})).toEqual([
      {text: 'each item in '},
      {code: 'In progress'},
    ]);
    expect(line('start')).toEqual([{text: 'each item in '}, {code: 'To do'}]);
    expect(line('start', {columnId: 'gone'})).toEqual([
      {text: 'each item in a column it no longer has'},
    ]);
  });

  it('says which agent a session’s event listens to, or any', () => {
    expect(line('session_finished')).toEqual([{text: 'any agent'}]);
    expect(line('question_asked', {agentId: 'build'})).toEqual([
      {text: 'from '},
      {code: 'Build'},
    ]);
  });

  it('reads an event with no settings from the first sentence of what the catalog says it does', () => {
    expect(line('before_item_moved')).toEqual([
      {text: 'A work item is about to move, by a drag or a Move.'},
    ]);
    expect(line('end')).toEqual([
      {text: 'The person approves the task, before its folders go.'},
    ]);
  });

  it('says where Column is looks: in a column, or moving from or to one', () => {
    expect(line('column_is', {columnId: 'doing'})).toEqual([
      {text: 'in '},
      {code: 'In progress'},
    ]);
    expect(line('column_is', {columnId: 'done', which: 'to'})).toEqual([
      {text: 'moved to '},
      {code: 'Done'},
    ]);
    expect(line('column_is', {columnId: 'todo', which: 'from'})).toEqual([
      {text: 'moved from '},
      {code: 'To do'},
    ]);
    expect(line('column_is')).toEqual([{text: 'in '}, {text: 'no column yet'}]);
  });

  it('names each condition’s value', () => {
    expect(plainOf(line('moved_by', {by: 'agent'}))).toBe('by an agent');
    expect(plainOf(line('moved_by'))).toBe('by you');
    expect(plainOf(line('agent_is', {agentId: 'build'}))).toBe('Build');
    expect(plainOf(line('item_is', {state: 'waiting'}))).toBe('waiting on you');
    expect(plainOf(line('test_cases_pass'))).toBe('all of them');
    expect(line('test_cases_pass', {atLeast: 3})).toEqual([
      {text: 'at least '},
      {code: '3'},
    ]);
    expect(line('has_tag', {tag: 'auth'})).toEqual([{code: 'auth'}]);
    expect(plainOf(line('has_tag'))).toBe('no tag yet');
    expect(line('touches_files', {pattern: 'src/db/**'})).toEqual([
      {code: 'src/db/**'},
    ]);
    expect(line('column_has_room', {columnId: 'doing', max: 3})).toEqual([
      {code: 'In progress'},
      {text: ' has fewer than '},
      {code: '3'},
    ]);
  });

  it('quotes the first line of a Send’s message, then says who it goes to', () => {
    expect(
      line('send', {agentId: 'build', text: 'Do this item.\nThen stop.'}),
    ).toEqual([{text: '“Do this item.”'}, {text: ' → '}, {code: 'Build'}]);
    expect(plainOf(line('send', {text: 'Hand over your changes'}))).toBe(
      '“Hand over your changes” → no agent yet',
    );
    expect(plainOf(line('send', {agentId: 'build'}))).toBe('to Build');
    expect(plainOf(line('send'))).toBe('to no agent yet');
  });

  it('leads a Send’s line with its blocks: all four as the four blocks, else each as code', () => {
    expect(
      line('send', {
        agentId: 'build',
        text: '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}: make the change, with its tests.',
      }),
    ).toEqual([
      {text: 'the four blocks'},
      {text: ', '},
      {text: '“Do W{item.number}: make the change, with its tests.”'},
      {text: ' → '},
      {code: 'Build'},
    ]);
    expect(
      line('send', {
        agentId: 'build',
        text: '{item}\n\nReview W{item.number}; say what to fix',
      }),
    ).toEqual([
      {code: '{item}'},
      {text: ', '},
      {text: '“Review W{item.number}; say what to fix”'},
      {text: ' → '},
      {code: 'Build'},
    ]);
    expect(
      plainOf(line('send', {agentId: 'build', text: '{task} {item}'})),
    ).toBe('{task}, {item} → Build');
    expect(
      plainOf(line('send', {agentId: 'build', text: 'Read {item} now.'})),
    ).toBe('{item}, “Read {item} now.” → Build');
  });

  it('says whose conversation Clear session ends, or that it has no agent', () => {
    expect(line('clear_session', {agentId: 'build'})).toEqual([
      {code: 'Build'},
      {text: "'s conversation"},
    ]);
    expect(plainOf(line('clear_session'))).toBe('no agent picked');
  });

  it('says what a Move moves, and where', () => {
    expect(line('move', {columnId: 'done'})).toEqual([
      {text: 'this item'},
      {text: ' to '},
      {code: 'Done'},
    ]);
    expect(plainOf(line('move', {columnId: 'doing', target: 'next'}))).toBe(
      'the next in To do to In progress',
    );
    expect(
      plainOf(line('move', {columnId: 'doing', target: 'number', number: 3})),
    ).toBe('W3 to In progress');
    expect(plainOf(line('move', {target: 'number'}))).toBe(
      'a work item by number to no column yet',
    );
  });

  it('quotes why Refuse refuses', () => {
    expect(line('refuse', {reason: 'In progress takes 3 at a time'})).toEqual([
      {text: '“In progress takes 3 at a time”'},
    ]);
    expect(plainOf(line('refuse'))).toBe('no reason yet');
  });
});

describe('stepName', () => {
  it('names a step by its node, with the column or agent it is about', () => {
    const name = (type: string, config: Record<string, unknown> = {}) =>
      stepName(node('n', type, config), whole, TYPES);

    expect(name('session_finished')).toBe('On session finished');
    expect(name('column_is', {columnId: 'doing', which: 'to'})).toBe(
      'Column is: In progress',
    );
    expect(name('move', {columnId: 'done'})).toBe('Move → Done');
    expect(name('send', {agentId: 'build'})).toBe('Send → Build');
    expect(name('agent_is', {agentId: 'build'})).toBe('Agent is: Build');
    expect(name('clear_session', {agentId: 'build'})).toBe(
      'Clear session: Build',
    );
    expect(name('send')).toBe('Send');
    expect(name('clear_session')).toBe('Clear session');
  });
});
