import {describe, expect, it} from 'vite-plus/test';
import {agent, CODING_AGENTS, column, node} from '../testing/fixtures';
import {
  agentLine,
  columnLine,
  counted,
  draftOf,
  nodesUsing,
  sendsTo,
} from './lists';

describe('columnLine', () => {
  it('says new tasks start in one, and that a done one approves them', () => {
    expect(columnLine({category: 'unstarted'})).toBe('new tasks start here');
    expect(columnLine({category: 'started'})).toBe('started');
    expect(columnLine({category: 'done'})).toBe(
      'done: moving a task here approves it',
    );
  });
});

describe('nodesUsing', () => {
  it('counts the nodes that name the column: among those checked, as where to go or where to take from', () => {
    const nodes = [
      node('a', 'column_is', {columnIds: ['review', 'doing']}),
      node('b', 'move', {
        columnId: 'done',
        target: 'next',
        fromColumnId: 'doing',
      }),
      node('c', 'move', {columnId: 'doing'}),
      node('d', 'send'),
    ];

    expect(nodesUsing('doing', nodes)).toBe(3);
    expect(nodesUsing('review', nodes)).toBe(1);
    expect(nodesUsing('done', nodes)).toBe(1);
    expect(nodesUsing('todo', nodes)).toBe(0);
  });
});

describe('sendsTo', () => {
  it('counts the Sends that go to the agent, and nothing else that names it', () => {
    const nodes = [
      node('a', 'send', {agentId: 'build'}),
      node('b', 'send', {agentId: 'review'}),
      node('c', 'agent_is', {agentIds: ['build']}),
      node('d', 'send', {agentId: 'build'}),
      node('e', 'clear_session', {agentId: 'build'}),
      node('f', 'session_finished', {agentId: 'build'}),
    ];

    expect(sendsTo('build', nodes)).toBe(2);
    expect(sendsTo('review', nodes)).toBe(1);
    expect(sendsTo('gone', nodes)).toBe(0);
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

describe('draftOf', () => {
  it('opens a column as it is', () => {
    expect(
      draftOf(column('done', {name: 'Done', color: 'green', category: 'done'})),
    ).toEqual({name: 'Done', color: 'green', category: 'done'});
  });

  it('opens a new one gray and started, with no name yet', () => {
    expect(draftOf(null)).toEqual({
      name: '',
      color: 'gray',
      category: 'started',
    });
  });
});
