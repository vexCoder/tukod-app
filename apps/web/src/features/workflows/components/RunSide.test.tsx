import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {BoardWorkItem, WorkItemEvent} from '@/lib/api';
import {agent, column, node, TYPES, wire, workflow} from '../testing/fixtures';
import {followOf} from '../utils/run';
import {ProblemsSide, RunSide} from './RunSide';

const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('review', {name: 'Review', color: 'indigo'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [agent('reviewer', {name: 'Reviewer'})],
  nodes: [
    node('moved', 'item_moved'),
    node('check', 'send', {agentId: 'reviewer', text: 'Review it'}),
    node('end', 'end'),
  ],
  wires: [wire('w', 'moved', 'check')],
});

const sent = (seq: number): WorkItemEvent =>
  ({
    id: `e${seq}`,
    sessionId: 's',
    seq,
    createdAt: new Date(`2026-12-02T14:0${seq}:00`),
    type: 'prompt',
    data: {
      text: `Review W3, round ${seq}`,
      source: {from: 'Workflow', nodeId: 'check'},
    },
    workItemId: 'i3',
    author: 'Reviewer',
  }) as WorkItemEvent;

const item = (held: boolean): BoardWorkItem =>
  ({
    id: 'i3',
    number: 3,
    title: 'Review the schema',
    columnId: 'review',
    sessions: [],
    held: held
      ? {nodeId: 'check', agentId: 'reviewer', text: 'Review it', at: ''}
      : null,
  }) as unknown as BoardWorkItem;

async function renderRun(held: boolean, others = [3, 5]) {
  const events = [1, 2, 3, 4, 5].map(sent);
  const onKeepGoing = vi.fn<() => void>();
  const onStopHere = vi.fn<() => void>();
  await render(
    <RunSide
      whole={whole}
      types={TYPES}
      item={item(held)}
      events={events}
      follow={followOf(item(held), events, whole)}
      others={others}
      onKeepGoing={onKeepGoing}
      onStopHere={onStopHere}
    />,
  );
  return {onKeepGoing, onStopHere};
}

describe('RunSide', () => {
  it('heads the run with the item and its column, saying another item’s run is its own', async () => {
    await renderRun(false);

    await expect
      .element(page.getByRole('complementary', {name: 'W3 Review the schema'}))
      .toMatchTextContent(
        /^W3 Review the schemaReviewOne run of Default, for this item\. Each work item runs on its own: W5's run is separate\./,
      );
  });

  it('leaves the other items out when it is the only one', async () => {
    await renderRun(false, [3]);

    await expect
      .element(page.getByRole('complementary', {name: 'W3 Review the schema'}))
      .toMatchTextContent(/One run of Default, for this item\.$/);
  });

  it('asks whether a stopped loop goes on, saying who sent it, where it is held and what each answer does', async () => {
    const {onKeepGoing, onStopHere} = await renderRun(true);
    const stop = page.getByRole('region', {name: 'Stopped after 5 rounds'});

    await expect
      .element(stop)
      .toMatchTextContent(
        "Reviewer has been sent W3 5 times without you stepping in. It's held in Review. Keep going?",
      );
    await expect
      .element(stop)
      .toMatchTextContent(
        "Keep going allows 5 more rounds. Stop here leaves W3 in Review for you; drag it to Done when it's good.",
      );
    expect(
      page
        .getByRole('list', {name: 'Rounds'})
        .getByRole('listitem')
        .elements()
        .map(e => e.textContent),
    ).toEqual(
      [1, 2, 3, 4, 5].map(
        n => `round ${n}Reviewer was sent: Review W3, round ${n}`,
      ),
    );
    await stop.getByRole('button', {name: 'Keep going'}).click();
    await stop.getByRole('button', {name: 'Stop here'}).click();

    expect([
      onKeepGoing.mock.calls.length,
      onStopHere.mock.calls.length,
    ]).toEqual([1, 1]);
  });

  it('asks nothing while the loop runs', async () => {
    await renderRun(false);

    await expect
      .element(page.getByRole('region', {name: 'Stopped after 5 rounds'}))
      .not.toBeInTheDocument();
  });
});

describe('ProblemsSide', () => {
  it('fixes a column’s problem in Columns and a node’s on the canvas, and lists what is fine', async () => {
    const onOpenColumns = vi.fn<() => void>();
    const onShowNode = vi.fn<(id: string) => void>();
    await render(
      <ProblemsSide
        whole={whole}
        problems={[
          {
            level: 'error',
            message: 'No done column.',
            fix: 'Mark a column "Done".',
          },
          {
            level: 'error',
            message: 'Send has no agent.',
            fix: 'Pick one of the named agents.',
            nodeId: 'check',
          },
          {
            level: 'error',
            message: 'No agent is ever sent anything.',
            fix: 'Wire an event to a Send.',
          },
        ]}
        onOpenColumns={onOpenColumns}
        onShowNode={onShowNode}
      />,
    );
    const card = (title: string) => page.getByRole('listitem', {name: title});

    await card('No done column.')
      .getByRole('button', {name: 'Open Columns'})
      .click();
    await card('Send has no agent.')
      .getByRole('button', {name: 'Show it on the canvas'})
      .click();

    expect(onOpenColumns).toHaveBeenCalledOnce();
    expect(onShowNode.mock.calls).toEqual([['check']]);
    expect(
      card('No agent is ever sent anything.').getByRole('button').elements(),
    ).toEqual([]);
    await expect
      .element(page.getByRole('region', {name: 'Checked and fine'}))
      .toMatchTextContent(/A done column/);
  });
});
