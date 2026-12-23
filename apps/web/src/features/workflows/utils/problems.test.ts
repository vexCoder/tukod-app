import {describe, expect, it} from 'vite-plus/test';
import {agent, column, node, wire, workflow} from '../testing/fixtures';
import {checksOf, errorCount, fineOf, wordsOf} from './problems';

describe('wordsOf', () => {
  const noAgent = (label: string) => ({
    level: 'error' as const,
    message: `${label} has no agent.`,
    fix: 'Pick one of the agents.',
    nodeId: 'n',
  });

  it('says what a Reset with no agent needs, and tags its node to pick one', () => {
    expect(wordsOf(noAgent('Reset'), node('n', 'clear_session'))).toEqual({
      title: 'Reset has no agent.',
      why: 'Pick the agent whose conversation it ends, or remove the node.',
      tag: 'Pick an agent',
    });
  });

  it('tags a node in the wrong chain with what it needs, without its name', () => {
    const message = 'Moved by? needs a task move.';
    const fix = 'Wire it after On task moved or On before move.';

    expect(
      wordsOf(
        {level: 'error', message, fix, nodeId: 'n'},
        node('n', 'moved_by'),
      ),
    ).toEqual({title: message, why: fix, tag: 'Needs a task move'});
  });

  it('reads any other problem as the API says it', () => {
    expect(wordsOf(noAgent('Send'), node('n', 'send'))).toEqual({
      title: 'Send has no agent.',
      why: 'Pick one of the agents.',
      tag: 'Send has no agent.',
    });
    expect(
      wordsOf(
        {level: 'error', message: 'Move has no task number.', fix: 'Give it.'},
        undefined,
      ),
    ).toEqual({
      title: 'Move has no task number.',
      why: 'Give it.',
      tag: 'Move has no task number.',
    });
  });
});

describe('errorCount', () => {
  it('counts what stops it working, not what only might', () => {
    expect(
      errorCount([
        {level: 'error', message: 'a', fix: ''},
        {level: 'warning', message: 'b', fix: ''},
        {level: 'error', message: 'c', fix: ''},
      ]),
    ).toBe(2);
  });
});

describe('checksOf and fineOf', () => {
  const valid = workflow({
    agents: [agent('build'), agent('reviewer')],
    columns: [
      column('todo', {category: 'unstarted'}),
      column('done', {category: 'done'}),
    ],
    nodes: [
      node('moved', 'task_moved'),
      node('into', 'column_is', {columnIds: ['todo']}),
      node('do', 'send', {agentId: 'build'}),
      node('clear', 'clear_session', {agentId: 'reviewer'}),
    ],
    wires: [wire('w1', 'moved', 'into'), wire('w2', 'into', 'do', 'todo')],
  });
  const TELLS = 'An agent that an event’s chain tells something';
  const PICKED = 'An agent picked on every node that needs one';
  /** Whether it has what the text says. */
  const has = (whole: typeof valid, text: string) =>
    checksOf(whole).find(c => c.text === text)?.ok;
  /** Whether every node that needs an agent has one, with one more node. */
  const pickedWith = (type: string, config: Record<string, unknown>) =>
    has(
      {...valid, nodes: [...valid.nodes, node('again', type, config)]},
      PICKED,
    );

  it('finds both things a valid workflow has', () => {
    expect(fineOf(valid)).toEqual([TELLS, PICKED]);
  });

  it.each(['send', 'clear_session'])(
    'finds a %s with no agent, or one the workflow no longer has',
    type => {
      expect(pickedWith(type, {})).toBe(false);
      expect(pickedWith(type, {agentId: 'gone'})).toBe(false);
      expect(pickedWith(type, {agentId: 'build'})).toBe(true);
    },
  );

  it('finds a check of agents with none of them in the workflow', () => {
    expect(pickedWith('agent_is', {})).toBe(false);
    expect(pickedWith('agent_is', {agentIds: ['gone']})).toBe(false);
    expect(pickedWith('agent_is', {agentIds: ['gone', 'build']})).toBe(true);
  });

  it('needs no agent on an event that listens to any', () => {
    expect(pickedWith('session_finished', {agentId: null})).toBe(true);
  });

  it('counts an agent told by a Send, once an event’s chain reaches it', () => {
    const told = (wires: typeof valid.wires) => has({...valid, wires}, TELLS);

    expect(told([wire('w', 'moved', 'do')])).toBe(true);
    expect(told([wire('w', 'moved', 'clear')])).toBe(false);
    expect(told([])).toBe(false);
  });

  it('goes round a loop in the graph without going round for ever', () => {
    expect(
      has(
        {
          ...valid,
          wires: [
            wire('w1', 'moved', 'into'),
            wire('w2', 'into', 'clear', 'todo'),
            wire('w3', 'clear', 'into'),
          ],
        },
        TELLS,
      ),
    ).toBe(false);
  });

  it('finds what is missing: an On before move’s chain only checks', () => {
    const before = workflow({
      nodes: [node('check', 'before_task_moved'), node('do', 'send')],
      wires: [wire('w1', 'check', 'do')],
    });

    expect(checksOf(before)).toEqual([
      {text: TELLS, ok: false},
      {text: PICKED, ok: false},
    ]);
    expect(fineOf(before)).toEqual([]);
  });
});
