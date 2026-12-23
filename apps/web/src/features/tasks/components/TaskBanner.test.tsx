import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, type Seeded, seedTask, WithTask} from '../testing/seed';
import {TaskBanner} from './TaskBanner';

const DAY = 24 * 60 * 60_000;

/** The banner of TUK-1 over a word of its page, once `seed` has closed it or not. */
async function openBanner(
  seed?: (backend: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async backend => {
    seeded = await seedTask(backend);
    await seed?.(backend, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({task}) => (
          <>
            <TaskBanner task={task} className="px-48" />
            <p>Its page</p>
          </>
        )}
      </WithTask>
    );
  });
  await expect.element(page.getByText('Its page')).toBeVisible();
  return {...mounted, ...seeded};
}

const cancelled = () => page.getByRole('region', {name: 'Cancelled'});
const archived = () => page.getByRole('region', {name: 'Archived'});

/** Cancelled three days ago. */
async function threeDaysAgo(backend: FakeBackend, {taskId}: Seeded) {
  await backend.api.tasks.cancelTask({id: taskId});
  backend.changeTask(taskId, {cancelledAt: new Date(Date.now() - 3 * DAY)});
}

// As wide as a page beside the sidebar.
beforeEach(async () => {
  await page.viewport(1000, 600);
});

describe('TaskBanner', () => {
  it('shows nothing while the task is open', async () => {
    await openBanner();

    expect(page.getByRole('region').elements()).toEqual([]);
  });

  it('says how long ago the task was cancelled, and what was kept', async () => {
    await openBanner(threeDaysAgo);

    await expect
      .element(cancelled().getByText('Cancelled 3 days ago.'))
      .toBeVisible();
    await expect
      .element(
        cancelled().getByText(
          'Its agents are stopped; its worktree and branch are kept.',
        ),
      )
      .toBeVisible();
    expect(archived().elements()).toEqual([]);
  });

  it('restores the task at once, and goes', async () => {
    const {backend, taskId} = await openBanner(threeDaysAgo);

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
  });

  it('asks before it deletes the task', async () => {
    const {backend, taskId} = await openBanner(threeDaysAgo);

    await cancelled().getByRole('button', {name: 'Delete task…'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Delete TUK-1?'});
    await expect.element(dialog).toBeVisible();
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([]);
    await dialog.getByRole('button', {name: 'Delete task'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.deleteTask'))
      .toEqual([{id: taskId}]);
  });

  it('says how long ago the task was archived, with only deleting it left', async () => {
    const {backend, taskId} = await openBanner((b, seeded) => {
      b.archive(seeded.taskId);
      b.changeTask(seeded.taskId, {archivedAt: new Date(Date.now() - DAY)});
    });

    await expect
      .element(archived())
      .toHaveTextContent(
        'Archived 1 day ago.You can read it, not change it.Delete task…',
      );
    expect(cancelled().elements()).toEqual([]);
    await archived().getByRole('button', {name: 'Delete task…'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Delete TUK-1?'});
    // Its folder is gone already, so nothing more of it is lost.
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete TUK-1?Its whole history goes. This can’t be undone.Its branch stays.Keep itEscDelete taskEnter',
      );
    expect(callsTo(backend, 'tasks.board.wouldLose')).toEqual([]);
    await dialog.getByRole('button', {name: 'Delete task'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.deleteTask'))
      .toEqual([{id: taskId}]);
  });

  it('says the task is being archived while its folder goes, with nothing to press', async () => {
    await openBanner((b, {taskId}) =>
      b.changeTask(taskId, {cleaning: {kind: 'archive', error: null}}),
    );

    const going = page.getByRole('region', {name: 'Archiving'});
    await expect.element(going).toBeVisible();
    expect(going.getByRole('button').elements()).toEqual([]);
  });
});
