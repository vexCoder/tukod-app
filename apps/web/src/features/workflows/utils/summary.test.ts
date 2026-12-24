import {describe, expect, it} from 'vite-plus/test';
import {agent, column, node, TYPES, workflow} from '../testing/fixtures';
import {plainOf, summaryOf} from './summary';

const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('doing', {name: 'In progress'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [
    agent('build', {name: 'Build'}),
    agent('review', {name: 'Reviewer'}),
  ],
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
    expect(line('comment_added')).toEqual([{text: 'You commented on a task.'}]);
    expect(line('work_items_done')).toEqual([
      {
        text: 'All of its work items are done, with none asked to change since.',
      },
    ]);
  });

  it('says which column Which column? goes by, leaving the columns to its ways out', () => {
    const which = (config: Record<string, unknown>) =>
      line('column_is', {columnIds: ['doing'], ...config});

    expect(which({which: 'to'})).toEqual([{text: 'the one it moved to'}]);
    expect(which({which: 'from'})).toEqual([{text: 'the one it moved from'}]);
    expect(which({which: 'in'})).toEqual([{text: 'the one it is in'}]);
    expect(line('task_is')).toEqual([{text: 'what it is doing'}]);
  });

  it('names each check’s value', () => {
    expect(plainOf(line('moved_by', {by: 'agent'}))).toBe('by an agent');
    expect(plainOf(line('moved_by', {by: 'workflow'}))).toBe('by the workflow');
    expect(plainOf(line('moved_by'))).toBe('by you');
    expect(plainOf(line('agent_is', {agentIds: ['build']}))).toBe('Build');
    expect(plainOf(line('test_cases_pass'))).toBe('all of them');
    expect(line('test_cases_pass', {atLeast: 3})).toEqual([
      {text: 'at least '},
      {code: '3'},
    ]);
    expect(line('has_label', {labels: ['auth']})).toEqual([{code: 'auth'}]);
    expect(line('touches_files', {patterns: ['src/db/**']})).toEqual([
      {code: 'src/db/**'},
    ]);
    expect(line('column_has_room', {columnId: 'doing', max: 3})).toEqual([
      {code: 'In progress'},
      {text: ' has fewer than '},
      {code: '3'},
    ]);
  });

  it('names every agent, label or path a check takes, any of which will do', () => {
    expect(line('agent_is', {agentIds: ['build', 'review']})).toEqual([
      {code: 'Build'},
      {text: ' or '},
      {code: 'Reviewer'},
    ]);
    expect(plainOf(line('has_label', {labels: ['auth', 'db', 'api']}))).toBe(
      'auth, db or api',
    );
    expect(line('has_label', {labels: ['auth', 'db']})).toEqual([
      {code: 'auth'},
      {text: ' or '},
      {code: 'db'},
    ]);
    expect(line('touches_files', {patterns: ['src/db/**', '*.sql']})).toEqual([
      {code: 'src/db/**'},
      {text: ' or '},
      {code: '*.sql'},
    ]);
  });

  it('leaves out a column or agent the workflow no longer has', () => {
    expect(plainOf(line('move', {columnId: 'gone'}))).toBe(
      'this task to no column yet',
    );
    expect(plainOf(line('agent_is', {agentIds: ['gone']}))).toBe(
      'no agent yet',
    );
  });

  it('says a check that takes nothing yet has none', () => {
    expect(plainOf(line('agent_is'))).toBe('no agent yet');
    expect(plainOf(line('has_label'))).toBe('no label yet');
    expect(plainOf(line('touches_files'))).toBe('no files yet');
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

  it('quotes a Send’s first line with its blanks as written, past any blank lines', () => {
    expect(
      line('send', {
        agentId: 'build',
        text: '\n\nDo the work items of {task.key}.\nIn order.',
      }),
    ).toEqual([
      {text: '“Do the work items of {task.key}.”'},
      {text: ' → '},
      {code: 'Build'},
    ]);
  });

  it('says whose conversation Reset ends, or that it has no agent', () => {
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

  it('quotes why Block blocks', () => {
    expect(line('refuse', {reason: 'In progress takes 3 at a time'})).toEqual([
      {text: '“In progress takes 3 at a time”'},
    ]);
    expect(plainOf(line('refuse', {reason: ' '}))).toBe('no reason yet');
  });

  it('says a node of a kind tukod no longer has is one', () => {
    expect(
      summaryOf({...node('n', 'send'), type: 'start_requested'}, whole, TYPES),
    ).toEqual([{text: 'a node tukod has no more'}]);
  });
});
