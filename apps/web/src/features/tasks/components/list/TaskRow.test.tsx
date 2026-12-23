import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardTask, Workflow} from '@/lib/api';
import {renderComponent} from '@/testing/render-component';
import {agentSession, boardTask, taskAgent} from '../../testing/records';
import {TaskRow, type TaskRowProps} from './TaskRow';

beforeEach(async () => {
  await page.viewport(1200, 800);
});

const NOW = new Date('2026-12-22T12:00:00Z');
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * 60_000);

const BOARD: Workflow = {
  workflow: {id: 'board', name: 'Default', createdAt: NOW, updatedAt: NOW},
  columns: [],
  agents: [],
  nodes: [],
  wires: [],
};

/** TUK-1, Google auth, as a row of the list. */
async function mountRow(
  fields: Partial<BoardTask> = {},
  props: Partial<TaskRowProps> = {},
) {
  const task = boardTask(1, {
    title: 'Google auth',
    updatedAt: ago(120),
    ...fields,
  });
  await renderComponent(() => (
    <div data-testid="row">
      <TaskRow
        task={task}
        board={BOARD}
        now={NOW}
        onMove={() => {}}
        {...props}
      />
    </div>
  ));
  await expect
    .element(page.getByRole('link', {name: 'Google auth'}))
    .toBeVisible();
}

const row = () => page.getByTestId('row');
const titleColor = () =>
  getComputedStyle(row().getByText('Google auth').element()).color;

describe('TaskRow', () => {
  it('shows its key, title, work items, tests, type and when it last changed, and opens its page', async () => {
    await mountRow({
      type: 'fix',
      workItems: [
        {number: 1, title: 'One', status: 'done'},
        {number: 2, title: 'Two', status: 'todo'},
      ],
      tests: {passed: 2, total: 4},
    });

    await expect
      .element(row())
      .toHaveTextContent('TUK-1Google auth1/22/4fix2h');
    await expect
      .element(row().getByLabelText('1/2 work items done'))
      .toBeVisible();
    await expect
      .element(row().getByLabelText('2/4 tests passed'))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', {name: 'Google auth'}))
      .toHaveAttribute('href', '/projects/project-1/tasks/task-1');
  });

  it('says what its agent is doing in its card’s words, and when that changed', async () => {
    await mountRow({
      agents: [taskAgent()],
      sessions: [agentSession('s-build', 'working', {updatedAt: ago(3)})],
    });

    await expect
      .element(row())
      .toHaveTextContent('TUK-1Google authBuild is workingfeat3m');
  });

  it('says why a move was refused', async () => {
    await mountRow({}, {refused: {id: 'r1', text: 'Move to Review refused'}});
    await expect
      .element(row().getByText('Move to Review refused'))
      .toBeVisible();
  });

  it('says what went wrong in its line’s place', async () => {
    await mountRow({agents: [taskAgent()]}, {error: 'No such column.'});

    await expect
      .element(row().getByRole('alert'))
      .toHaveTextContent('No such column.');
    await expect
      .element(row().getByText('Build is working'))
      .not.toBeInTheDocument();
  });

  it('is fainter once it is cancelled', async () => {
    await mountRow({cancelledAt: ago(5)});

    // The muted of the dark theme, where an open one's title is bright.
    expect(titleColor()).toBe('rgb(138, 139, 145)');
  });
});
