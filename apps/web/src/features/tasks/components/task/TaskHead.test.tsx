import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useTask} from '../../api/tasks';
import type {Task} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {OneEditAtATime} from '../EditInPlace';
import {TaskHead} from './TaskHead';

/** The head of the task as the cache keeps it, as its page shows it. */
function Head({taskId}: {taskId: string}) {
  const {data: task} = useTask(taskId);
  return task ? (
    <ReadOnly value={lockedBy(task)}>
      <OneEditAtATime>
        <TaskHead task={task} />
      </OneEditAtATime>
    </ReadOnly>
  ) : null;
}

/** TUK-1, a fix, with the fields given, closed as `closed` says. */
async function openHead(
  fields: Partial<Pick<Task, 'overview'>> = {},
  closed: 'archived' | 'cancelled' | null = null,
) {
  let taskId = '';
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const {projectId} = withProject(backend, 'tukod');
    ({id: taskId} = await backend.api.tasks.createTask({
      projectId,
      title: 'Sign out everywhere',
      type: 'fix',
      ...fields,
    }));
    if (closed === 'archived') backend.archive(taskId);
    if (closed === 'cancelled') {
      await backend.api.tasks.cancelTask({id: taskId});
    }
    return <Head taskId={taskId} />;
  });
  await expect
    .element(page.getByRole('heading', {level: 1}))
    .toHaveTextContent('Sign out everywhere');
  return {...mounted, taskId};
}

/** What the task's menu offers. */
async function menu() {
  await page.getByRole('button', {name: "TUK-1's actions"}).click();
  await expect.element(page.getByRole('menuitem').first()).toBeVisible();
  return page
    .getByRole('menuitem')
    .elements()
    .map(item => item.textContent);
}

const updates = (backend: FakeBackend) =>
  backend.calls
    .filter(call => call.path === 'tasks.updateTask')
    .map(call => call.input);

describe('TaskHead', () => {
  it('shows its title and its overview', async () => {
    await openHead({
      overview: 'Every session ends at once.\nOn every device.',
    });

    await expect
      .element(page.getByText('Every session ends at once. On every device.'))
      .toBeVisible();
  });

  it('offers only to delete it once archived, and nothing to edit', async () => {
    await openHead({}, 'archived');

    expect(page.getByRole('button', {name: /^(Edit|Add)/}).elements()).toEqual(
      [],
    );
    expect(await menu()).toEqual(['Delete task…']);
  });

  it('offers to restore it once cancelled, and nothing to edit', async () => {
    await openHead({}, 'cancelled');

    expect(page.getByRole('button', {name: /^(Edit|Add)/}).elements()).toEqual(
      [],
    );
    expect(await menu()).toEqual(['Restore task', 'Archive…', 'Delete task…']);
  });

  it('offers to cancel, archive and delete an open task, not to start it: moving it does', async () => {
    await openHead();

    expect(await menu()).toEqual(['Cancel task…', 'Archive…', 'Delete task…']);
  });

  it('saves its title and its overview, each on its own', async () => {
    const {backend, taskId} = await openHead({overview: 'Every session ends'});

    await page.getByRole('button', {name: 'Edit title'}).click();
    await page.getByLabelText('Title').fill('Sign out of every device');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByRole('heading', {level: 1}))
      .toHaveTextContent('Sign out of every device');
    await page.getByText('Every session ends').dblClick();
    await page.getByLabelText('Overview').fill(' No session is left ');
    await userEvent.keyboard('{Enter}');

    await expect.element(page.getByText('No session is left')).toBeVisible();
    expect(updates(backend)).toEqual([
      {id: taskId, title: 'Sign out of every device'},
      {id: taskId, overview: 'No session is left'},
    ]);
  });

  it('refuses a blank title', async () => {
    const {backend} = await openHead();

    await page.getByRole('button', {name: 'Edit title'}).click();
    await page.getByLabelText('Title').fill('  ');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('A task needs a title.');
    expect(updates(backend)).toEqual([]);
  });

  it('offers to add an overview while it has none', async () => {
    await openHead();
    await expect
      .element(page.getByRole('button', {name: 'Add overview'}))
      .toBeVisible();
  });
});
