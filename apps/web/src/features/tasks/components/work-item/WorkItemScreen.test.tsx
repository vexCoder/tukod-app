import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {WorkItemScreen} from './WorkItemScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** The page of TUK-1's W`number`, once `more` has set the task up. */
async function openScreen(
  number: number,
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more?.(b, seeded);
    const {projectId, taskId} = seeded;
    return {
      ui: (
        <WorkItemScreen projectId={projectId} taskId={taskId} number={number} />
      ),
      route: '/projects/$projectId/tasks/$taskId/items/$number',
      path: `/projects/${projectId}/tasks/${taskId}/items/${number}`,
    };
  });
  await expect.element(back()).toBeVisible();
  return {...mounted, ...seeded};
}

const back = () => page.getByRole('link', {name: 'Back to Board'});
const start = () => page.getByRole('button', {name: 'Start'});
const issue = () => page.getByRole('article', {name: 'W1 Google OAuth client'});
const oneItem =
  (column?: keyof Seeded['column'], outcome: string | null = null) =>
  async (b: FakeBackend, seeded: Seeded) => {
    await addItem(b, seeded, 'Google OAuth client', {column});
    if (outcome) b.changeWorkItem(seeded.taskId, 1, {outcome});
  };

describe('WorkItemScreen', () => {
  it('says the task is gone, with the way back to its board', async () => {
    const {history, projectId, taskId} = await openScreen(1, async b => {
      b.tasks.splice(0, 1);
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await back().click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
  });

  it('says the task has no such work item', async () => {
    await openScreen(7, oneItem());

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W7'}))
      .toBeVisible();
    await expect.element(start()).not.toBeInTheDocument();
  });

  it('shows it as an issue beside its properties, its outcome only once it has one', async () => {
    await openScreen(1, oneItem());

    await expect.element(issue()).toBeVisible();
    await expect
      .element(page.getByRole('complementary', {name: 'Properties'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: 'Test cases'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: 'Comments'}))
      .toBeVisible();
    await expect
      .element(issue().getByRole('region', {name: /^Outcome/}))
      .not.toBeInTheDocument();
  });

  it('shows what its agent said it did', async () => {
    await openScreen(1, oneItem('review', 'The client refreshes its tokens.'));

    await expect
      .element(issue().getByRole('region', {name: 'Outcome, from Claude Code'}))
      .toHaveTextContent(
        'Outcome, from Claude CodeThe client refreshes its tokens.',
      );
  });

  it('starts it while it hasn’t started, then can’t again', async () => {
    const {backend, taskId} = await openScreen(1, oneItem());

    await start().click();

    await expect.element(start()).toBeDisabled();
    expect(callsTo(backend, 'tasks.board.startWorkItems')).toEqual([
      {taskId, numbers: [1]},
    ]);
    expect(page.getByRole('alert').elements()).toEqual([]);
  });

  it('can’t start it once it has started', async () => {
    await openScreen(1, oneItem('doing'));

    await expect.element(start()).toBeDisabled();
  });

  it('says why starting it was refused', async () => {
    await openScreen(1, async (b, seeded) => {
      await oneItem()(b, seeded);
      b.transitions.find(t => t.id === seeded.transition.start)!.before = [
        {type: 'run_check', command: 'pnpm lint'},
      ];
      b.checkResults.set('pnpm lint', {exitCode: 1, output: ''});
    });

    await start().click();

    await expect
      .element(issue().getByRole('alert'))
      .toHaveTextContent('`pnpm lint` failed, with exit code 1.');
    await expect.element(start()).toBeEnabled();
  });

  it('says why a start was refused outright, and forgets it on the next try', async () => {
    const {backend} = await openScreen(1, oneItem());
    const board = backend.api.tasks.board;
    const startWorkItems = board.startWorkItems;
    board.startWorkItems = async () => {
      throw new Error('The board is busy.');
    };

    await start().click();
    await expect
      .element(issue().getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    board.startWorkItems = startWorkItems;
    await start().click();

    await expect.element(start()).toBeDisabled();
    expect(issue().getByRole('alert').elements()).toEqual([]);
  });

  it('goes back to the board once it is removed', async () => {
    const {history, projectId, taskId} = await openScreen(1, oneItem());

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/board`);
  });
});
