import {describe, expect, it} from 'vite-plus/test';
import {agent, CODING_AGENTS, column, node} from '../testing/fixtures';
import {
  agentLine,
  categoryOf,
  columnLine,
  counted,
  draftOf,
  firstSendTo,
  nodesUsing,
  othersToStart,
  sendsTo,
} from './lists';

const columns = [
  column('backlog', {name: 'Backlog', category: 'unstarted'}),
  column('todo', {name: 'To do', category: 'unstarted'}),
  column('doing', {name: 'In progress'}),
  column('done', {name: 'Done', category: 'done'}),
];

describe('columnLine', () => {
  it('says new tasks land in the first not started column, and a done one approves them', () => {
    expect(columns.map(c => columnLine(c, columns))).toEqual([
      'new tasks land here',
      'not started',
      'started',
      'done: moving a task here approves it',
    ]);
  });
});

describe('nodesUsing', () => {
  it('counts the nodes that name the column, as where to go or where to take from', () => {
    const nodes = [
      node('a', 'column_is', {columnId: 'doing'}),
      node('b', 'move', {
        columnId: 'done',
        target: 'next',
        fromColumnId: 'doing',
      }),
      node('c', 'move', {columnId: 'doing'}),
      node('d', 'send'),
    ];

    expect(nodesUsing('doing', nodes)).toBe(3);
    expect(nodesUsing('done', nodes)).toBe(1);
    expect(nodesUsing('todo', nodes)).toBe(0);
  });
});

describe('sendsTo', () => {
  it('counts the Sends that go to the agent, and the Do work items it does', () => {
    const nodes = [
      node('a', 'send', {agentId: 'build'}),
      node('b', 'send', {agentId: 'review'}),
      node('c', 'agent_is', {agentId: 'build'}),
      node('d', 'send', {agentId: 'build'}),
      node('e', 'do_work_items', {agentId: 'build'}),
    ];

    expect(sendsTo('build', nodes)).toBe(3);
    expect(sendsTo('review', nodes)).toBe(1);
    expect(sendsTo('gone', nodes)).toBe(0);
  });

  it('counts no Send to the column’s agent, whoever was picked on it before', () => {
    expect(
      sendsTo('build', [node('a', 'send', {to: 'column', agentId: 'build'})]),
    ).toBe(0);
  });
});

describe('counted', () => {
  it('says one, or many', () => {
    expect([
      counted(1, 'node'),
      counted(4, 'node'),
      counted(0, 'Send'),
    ]).toEqual(['1 node', '4 nodes', '0 Sends']);
  });
});

describe('agentLine', () => {
  it('says the coding agent, its mode and effort in its words', () => {
    expect(
      agentLine(agent('r', {mode: 'plan', effort: 'high'}), CODING_AGENTS),
    ).toBe('Claude Code · plan · high');
    expect(
      agentLine(agent('a', {mode: 'default', effort: null}), CODING_AGENTS),
    ).toBe('Claude Code · ask');
    expect(agentLine(agent('e', {mode: 'acceptEdits'}), CODING_AGENTS)).toBe(
      'Claude Code · accept edits',
    );
  });

  it('leaves out its own defaults', () => {
    expect(
      agentLine(agent('b', {mode: null, effort: null}), CODING_AGENTS),
    ).toBe('Claude Code');
  });

  it('shows ids no coding agent names as they are', () => {
    expect(
      agentLine(
        agent('g', {agent: 'gemini', mode: 'auto', effort: 'max'}),
        CODING_AGENTS,
      ),
    ).toBe('gemini · auto · max');
    expect(agentLine(agent('w', {mode: 'yolo'}), CODING_AGENTS)).toBe(
      'Claude Code · yolo',
    );
  });
});

describe('firstSendTo', () => {
  it('finds the first node that tells the agent something, or none', () => {
    const nodes = [
      node('m', 'move'),
      node('s1', 'send', {agentId: 'review'}),
      node('s2', 'send', {agentId: 'build'}),
      node('s3', 'send', {agentId: 'build'}),
      node('o', 'agent_is', {agentId: 'other'}),
    ];

    expect(firstSendTo('build', nodes)).toBe('s2');
    expect(firstSendTo('other', nodes)).toBeNull();
    expect(
      firstSendTo('build', [
        node('c', 'send', {to: 'column', agentId: 'build'}),
        node('w', 'do_work_items', {agentId: 'build'}),
        ...nodes,
      ]),
    ).toBe('w');
  });
});

describe('draftOf and categoryOf', () => {
  it('opens a column’s category as its two checks, and reads them back', () => {
    expect(draftOf(columns[0]!, columns)).toEqual({
      name: 'Backlog',
      color: 'gray',
      agentId: null,
      landing: true,
      done: false,
    });
    expect(draftOf(columns[1]!, columns).landing).toBe(false);
    expect(draftOf(columns[3]!, columns).done).toBe(true);
    expect([
      categoryOf({landing: true, done: false}),
      categoryOf({landing: false, done: true}),
      categoryOf({landing: false, done: false}),
    ]).toEqual(['unstarted', 'done', 'started']);
  });
});

describe('draftOf', () => {
  it('opens with the agent that gets the column’s comments', () => {
    const review = column('review', {agentId: 'reviewer'});

    expect(draftOf(review, [review]).agentId).toBe('reviewer');
  });
});

describe('othersToStart', () => {
  it('starts the other not started columns when this one takes new tasks', () => {
    expect(
      othersToStart('doing', {landing: true, done: false}, columns),
    ).toEqual(['backlog', 'todo']);
    expect(othersToStart(null, {landing: true, done: false}, columns)).toEqual([
      'backlog',
      'todo',
    ]);
    expect(
      othersToStart('todo', {landing: false, done: false}, columns),
    ).toEqual([]);
  });
});
