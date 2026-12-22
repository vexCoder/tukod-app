import {describe, expect, it} from 'vite-plus/test';
import {agent, column, node, wire, workflow} from '../testing/fixtures';
import {checksOf, errorCount, fineOf, fixPlaceOf, wordsOf} from './problems';

describe('fixPlaceOf', () => {
  it('fixes a node’s problem on the canvas, a column’s in Columns, and others nowhere in particular', () => {
    expect(
      fixPlaceOf({
        level: 'error',
        message: 'Send has no agent.',
        fix: '',
        nodeId: 'n',
      }),
    ).toBe('canvas');
    expect(
      fixPlaceOf({level: 'error', message: 'No done column.', fix: ''}),
    ).toBe('columns');
    expect(
      fixPlaceOf({
        level: 'error',
        message: 'No column for new tasks.',
        fix: '',
      }),
    ).toBe('columns');
    expect(
      fixPlaceOf({
        level: 'error',
        message: 'No agent is ever told anything, so nothing happens to tasks.',
        fix: '',
      }),
    ).toBeNull();
  });
});

describe('wordsOf', () => {
  const noAgent = (label: string) => ({
    level: 'error' as const,
    message: `${label} has no agent.`,
    fix: 'Pick one of the named agents.',
    nodeId: 'n',
  });

  it('says what a Clear session with no agent needs, and tags its node to pick one', () => {
    expect(
      wordsOf(noAgent('Clear session'), node('n', 'clear_session')),
    ).toEqual({
      title: 'Clear session has no agent.',
      why: 'Pick the agent whose conversation it ends, or remove the node.',
      tag: 'Pick an agent',
    });
  });

  it('reads any other problem as the API says it', () => {
    expect(wordsOf(noAgent('Send'), node('n', 'send'))).toEqual({
      title: 'Send has no agent.',
      why: 'Pick one of the named agents.',
      tag: 'Send has no agent.',
    });
    expect(
      wordsOf(
        {level: 'error', message: 'No done column.', fix: 'Mark one.'},
        undefined,
      ),
    ).toEqual({
      title: 'No done column.',
      why: 'Mark one.',
      tag: 'No done column.',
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
      node('into', 'column_is'),
      node('do', 'do_work_items', {agentId: 'build'}),
      node('commented', 'comment_added'),
      node('pass', 'send', {to: 'column'}),
      node('clear', 'clear_session', {agentId: 'reviewer'}),
    ],
    wires: [wire('w1', 'moved', 'into'), wire('w2', 'into', 'do', 'false')],
  });
  const TELLS = 'An agent that an event’s chain tells something';
  const PICKED = 'An agent picked on every node that needs one';
  /** Whether it has what the text says. */
  const has = (whole: typeof valid, text: string) =>
    checksOf(whole).find(c => c.text === text)?.ok;

  it('finds all four things a valid workflow has', () => {
    expect(fineOf(valid)).toEqual([
      'A column new tasks land in',
      'A done column',
      TELLS,
      PICKED,
    ]);
  });

  it.each(['send', 'do_work_items', 'clear_session', 'agent_is'])(
    'finds a %s with no agent, or one the workflow no longer has',
    type => {
      const withNode = (config: Record<string, unknown>) => ({
        ...valid,
        nodes: [...valid.nodes, node('again', type, config)],
      });

      expect(has(withNode({}), PICKED)).toBe(false);
      expect(has(withNode({agentId: 'gone'}), PICKED)).toBe(false);
      expect(has(withNode({agentId: 'build'}), PICKED)).toBe(true);
    },
  );

  it('needs no agent picked on a Send to the column’s agent', () => {
    expect(
      has(
        {
          ...valid,
          nodes: [node('pass', 'send', {to: 'column', agentId: null})],
        },
        PICKED,
      ),
    ).toBe(true);
  });

  it('counts an agent told by Do work items or a Send, once an event’s chain reaches it', () => {
    const told = (wires: typeof valid.wires) => has({...valid, wires}, TELLS);

    expect(told([wire('w', 'moved', 'do')])).toBe(true);
    expect(told([wire('w', 'commented', 'pass')])).toBe(true);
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
            wire('w2', 'into', 'clear', 'true'),
            wire('w3', 'clear', 'into'),
          ],
        },
        TELLS,
      ),
    ).toBe(false);
  });

  it('finds what is missing: a Before task moved’s chain only checks', () => {
    const before = workflow({
      columns: [column('doing')],
      nodes: [node('check', 'before_task_moved'), node('do', 'send')],
      wires: [wire('w1', 'check', 'do')],
    });

    expect(checksOf(before).map(c => c.ok)).toEqual([
      false,
      false,
      false,
      false,
    ]);
    expect(fineOf(before)).toEqual([]);
  });
});
