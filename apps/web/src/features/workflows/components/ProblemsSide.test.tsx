import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {agent, column, node, wire, workflow} from '../testing/fixtures';
import {ProblemsSide} from './ProblemsSide';

const whole = workflow({
  columns: [
    column('todo', {name: 'To do', category: 'unstarted'}),
    column('review', {name: 'Review', color: 'indigo'}),
    column('done', {name: 'Done', category: 'done'}),
  ],
  agents: [agent('reviewer', {name: 'Reviewer'})],
  nodes: [
    node('moved', 'task_moved'),
    node('check', 'send', {agentId: 'reviewer', text: 'Review it'}),
  ],
  wires: [wire('w', 'moved', 'check')],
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
            message:
              'No agent is ever told anything, so nothing happens to tasks.',
            fix: 'Wire an event, like On task moved, through to Do work items.',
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
      card('No agent is ever told anything, so nothing happens to tasks.')
        .getByRole('button')
        .elements(),
    ).toEqual([]);
    await expect
      .element(page.getByRole('region', {name: 'Checked and fine'}))
      .toHaveTextContent(
        'Checked and fineA column new tasks land inA done columnAn agent that an event’s chain tells somethingAn agent picked on every node that needs one',
      );
  });
});
