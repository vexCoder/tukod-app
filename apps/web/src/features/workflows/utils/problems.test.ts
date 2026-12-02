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
        message: 'No column for new work items.',
        fix: '',
      }),
    ).toBe('columns');
    expect(
      fixPlaceOf({
        level: 'error',
        message: 'No agent is ever sent anything.',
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
      node('start', 'start'),
      node('end', 'end'),
      node('moved', 'item_moved'),
      node('into', 'column_is'),
      node('do', 'send', {agentId: 'build'}),
      node('clear', 'clear_session', {agentId: 'reviewer'}),
    ],
    wires: [wire('w1', 'moved', 'into'), wire('w2', 'into', 'do', 'false')],
  });

  it('finds all five things a valid workflow has', () => {
    expect(fineOf(valid)).toEqual([
      'Start and End are on the canvas',
      'A column new items land in',
      'A done column',
      'A Send that an event’s chain reaches',
      'An agent picked on every Send and every Clear session',
    ]);
  });

  it('finds a Clear session with no agent, or one the workflow no longer has', () => {
    const without = (config: Record<string, unknown>) =>
      checksOf({
        ...valid,
        nodes: [...valid.nodes, node('again', 'clear_session', config)],
      }).at(-1);

    expect(without({})).toEqual({
      text: 'An agent picked on every Send and every Clear session',
      ok: false,
    });
    expect(without({agentId: 'gone'})?.ok).toBe(false);
  });

  it('finds what is missing', () => {
    const before = workflow({
      columns: [column('doing')],
      nodes: [
        node('start', 'start'),
        node('check', 'before_item_moved'),
        node('do', 'send'),
      ],
      wires: [wire('w1', 'check', 'do')],
    });

    expect(checksOf(before).map(c => c.ok)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
    expect(fineOf(before)).toEqual([]);
  });
});
