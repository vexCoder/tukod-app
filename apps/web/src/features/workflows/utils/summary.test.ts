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
  it('says which agent a session’s event listens to, or any', () => {
    expect(line('session_finished')).toEqual([{text: 'any agent'}]);
    expect(line('question_asked', {agentId: 'build'})).toEqual([
      {text: 'from '},
      {code: 'Build'},
    ]);
  });

  it('reads a node with no settings from the first sentence of what the catalog says it does', () => {
    expect(line('before_task_moved')).toEqual([
      {text: 'A task is about to move, by a drag, an agent or a Move.'},
    ]);
    expect(line('comment_added')).toEqual([
      {text: 'The person commented on a task.'},
    ]);
    expect(line('work_items_done')).toEqual([
      {
        text: 'All of its work items are done, with none asked to change since.',
      },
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
    expect(plainOf(line('moved_by', {by: 'workflow'}))).toBe('by the workflow');
    expect(plainOf(line('moved_by'))).toBe('by you');
    expect(plainOf(line('agent_is', {agentId: 'build'}))).toBe('Build');
    expect(plainOf(line('task_is', {state: 'waiting'}))).toBe('waiting on you');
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
      line('send', {agentId: 'build', text: 'Look at it.\nThen stop.'}),
    ).toEqual([{text: '“Look at it.”'}, {text: ' → '}, {code: 'Build'}]);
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

  it('says a Send to the column’s agent goes to it, whoever was picked before', () => {
    expect(
      line('send', {to: 'column', agentId: null, text: '{task}\n\n{comment}'}),
    ).toEqual([
      {code: '{task}'},
      {text: ', '},
      {text: '“{comment}”'},
      {text: ' → '},
      {text: "the column's agent"},
    ]);
    expect(plainOf(line('send', {to: 'column', agentId: 'build'}))).toBe(
      "to the column's agent",
    );
  });

  it('says what Do work items tells its agent, and which agent that is', () => {
    expect(
      line('do_work_items', {
        agentId: 'build',
        text: '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}.',
      }),
    ).toEqual([
      {text: 'the four blocks'},
      {text: ', '},
      {text: '“Do W{item.number}.”'},
      {text: ' → '},
      {code: 'Build'},
    ]);
    expect(plainOf(line('do_work_items'))).toBe('to no agent yet');
    // Only a Send can go to the column's agent.
    expect(
      plainOf(line('do_work_items', {to: 'column', agentId: 'build'})),
    ).toBe('to Build');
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
      {text: 'this task'},
      {text: ' to '},
      {code: 'Done'},
    ]);
    expect(plainOf(line('move', {columnId: 'doing', target: 'next'}))).toBe(
      'the next in To do to In progress',
    );
    expect(
      plainOf(
        line('move', {
          columnId: 'done',
          target: 'next',
          fromColumnId: 'doing',
        }),
      ),
    ).toBe('the next in In progress to Done');
    expect(
      plainOf(line('move', {columnId: 'doing', target: 'number', number: 3})),
    ).toBe('#3 to In progress');
    expect(plainOf(line('move', {target: 'number'}))).toBe(
      'a task by number to no column yet',
    );
  });

  it('quotes why Refuse refuses', () => {
    expect(line('refuse', {reason: 'In progress takes 3 at a time'})).toEqual([
      {text: '“In progress takes 3 at a time”'},
    ]);
    expect(plainOf(line('refuse'))).toBe('no reason yet');
  });

  it('says a node of a kind tukod no longer has is one', () => {
    expect(
      summaryOf({...node('n', 'send'), type: 'start_requested'}, whole, TYPES),
    ).toEqual([{text: 'a node tukod has no more'}]);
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
    expect(name('send', {to: 'column', agentId: null})).toBe(
      "Send → the column's agent",
    );
    expect(name('do_work_items', {agentId: 'build'})).toBe(
      'Do work items: Build',
    );
    expect(name('column_has_room', {columnId: 'doing'})).toBe(
      'Column has room: In progress',
    );
    expect(name('agent_is', {agentId: 'build'})).toBe('Agent is: Build');
    expect(name('clear_session', {agentId: 'build'})).toBe(
      'Clear session: Build',
    );
    expect(name('send')).toBe('Send');
    expect(name('do_work_items')).toBe('Do work items');
    expect(name('move')).toBe('Move');
    expect(name('clear_session')).toBe('Clear session');
  });
});
