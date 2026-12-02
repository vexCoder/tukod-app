import {describe, expect, it} from 'vite-plus/test';
import {
  agent,
  CODING_AGENTS,
  column,
  node,
  workflow,
} from '../testing/fixtures';
import {
  agentLine,
  categoryOf,
  columnLine,
  counted,
  draftOf,
  firstSendTo,
  forkChoices,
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
  it('says new items land in the first not started column, and done ones are finished', () => {
    expect(columns.map(c => columnLine(c, columns))).toEqual([
      'new items land here',
      'not started',
      'started',
      'done: items here are finished',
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
  it('counts the Sends that go to the agent', () => {
    const nodes = [
      node('a', 'send', {agentId: 'build'}),
      node('b', 'send', {agentId: 'review'}),
      node('c', 'agent_is', {agentId: 'build'}),
      node('d', 'send', {agentId: 'build'}),
    ];

    expect(sendsTo('build', nodes)).toBe(2);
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
  it('says the coding agent, its mode and effort in its words, and whose it is', () => {
    expect(
      agentLine(
        agent('r', {mode: 'plan', effort: 'high', scope: 'task'}),
        CODING_AGENTS,
      ),
    ).toBe('Claude Code · plan · high · one per task');
    expect(
      agentLine(agent('a', {mode: 'default', effort: null}), CODING_AGENTS),
    ).toBe('Claude Code · ask · one per item');
    expect(agentLine(agent('e', {mode: 'acceptEdits'}), CODING_AGENTS)).toBe(
      'Claude Code · accept edits · one per item',
    );
  });

  it('leaves out its own defaults', () => {
    expect(
      agentLine(agent('b', {mode: null, effort: null}), CODING_AGENTS),
    ).toBe('Claude Code · one per item');
  });

  it('shows ids no coding agent names as they are', () => {
    expect(
      agentLine(
        agent('g', {agent: 'gemini', mode: 'auto', effort: 'max'}),
        CODING_AGENTS,
      ),
    ).toBe('gemini · auto · max · one per item');
    expect(agentLine(agent('w', {mode: 'yolo'}), CODING_AGENTS)).toBe(
      'Claude Code · yolo · one per item',
    );
  });
});

describe('firstSendTo', () => {
  it('finds the first Send to the agent, or none', () => {
    const nodes = [
      node('m', 'move'),
      node('s1', 'send', {agentId: 'review'}),
      node('s2', 'send', {agentId: 'build'}),
      node('s3', 'send', {agentId: 'build'}),
      node('o', 'agent_is', {agentId: 'other'}),
    ];

    expect(firstSendTo('build', nodes)).toBe('s2');
    expect(firstSendTo('other', nodes)).toBeNull();
  });
});

describe('draftOf and categoryOf', () => {
  it('opens a column’s category as its two checks, and reads them back', () => {
    expect(draftOf(columns[0]!, columns)).toEqual({
      name: 'Backlog',
      color: 'gray',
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

describe('othersToStart', () => {
  it('starts the other not started columns when this one takes new items', () => {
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

describe('forkChoices', () => {
  it('offers the other agents with the same coding agent', () => {
    const whole = workflow({
      agents: [
        agent('build'),
        agent('review'),
        agent('gem', {agent: 'gemini'}),
      ],
    });

    expect(
      forkChoices(whole.agents[0]!, 'claude-code', whole).map(a => a.id),
    ).toEqual(['review']);
    expect(forkChoices(null, 'gemini', whole).map(a => a.id)).toEqual(['gem']);
  });
});
