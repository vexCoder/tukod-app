import {describe, expect, it} from 'vite-plus/test';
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
const approved = () => page.getByRole('region', {name: 'Approved'});

/** Cancelled three days ago. */
async function threeDaysAgo(backend: FakeBackend, {taskId}: Seeded) {
  await backend.api.tasks.cancelTask({id: taskId});
  backend.changeTask(taskId, {cancelledAt: new Date(Date.now() - 3 * DAY)});
}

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
    expect(approved().elements()).toEqual([]);
  });

  it('restores the task at once, and goes', async () => {
    const {backend, taskId} = await openBanner(threeDaysAgo);

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
  });

  it('asks before it removes the task', async () => {
    const {backend, taskId} = await openBanner(threeDaysAgo);

    await cancelled().getByRole('button', {name: 'Remove…'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-1?'});
    await expect.element(dialog).toBeVisible();
    expect(callsTo(backend, 'tasks.removeTask')).toEqual([]);
    await dialog.getByRole('button', {name: 'Remove task'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.removeTask'))
      .toEqual([{id: taskId}]);
  });

  it('says how long ago the task was approved, with nothing to do about it', async () => {
    await openBanner((backend, {taskId}) => {
      backend.approve(taskId);
      backend.changeTask(taskId, {approvedAt: new Date(Date.now() - DAY)});
    });

    await expect
      .element(approved().getByText('Approved 1 day ago.'))
      .toBeVisible();
    expect(approved().getByRole('button').elements()).toEqual([]);
    expect(cancelled().elements()).toEqual([]);
  });

  it('says an approved task’s one folder is gone, and its branches stay', async () => {
    await openBanner((backend, {taskId}) => backend.approve(taskId));

    await expect
      .element(approved().getByText('Its folder is gone; its branches stay.'))
      .toBeVisible();
  });
});
