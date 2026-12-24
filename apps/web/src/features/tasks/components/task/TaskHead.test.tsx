import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useTask} from '../../api/tasks';
import type {Task} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {TaskHead} from './TaskHead';

/** The head of the task as the cache keeps it, as its page shows it. */
function Head({taskId}: {taskId: string}) {
  const {data: task} = useTask(taskId);
  return task ? <TaskHead task={task} onBoard={{needs: []}} /> : null;
}

const PLACE = {
  scope: 'api',
  module: 'users.ts',
  changes: 'A new column',
  impact: 'high' as const,
  notes: 'Every sign-in reads it',
};

/** TUK-1, a fix, with the fields given, closed as `closed` says. */
async function openHead(
  fields: Partial<Pick<Task, 'overview' | 'scope' | 'leftOut'>> = {},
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

const form = () => page.getByRole('form', {name: 'Edit the task'});

/** Opens the task to edit, from its menu. */
async function editTask() {
  await page.getByRole('button', {name: "TUK-1's actions"}).click();
  await page.getByRole('menuitem', {name: 'Edit task'}).click();
}
const updates = (backend: FakeBackend) =>
  backend.calls
    .filter(call => call.path === 'tasks.updateTask')
    .map(call => call.input);

describe('TaskHead', () => {
  it('shows its key, type and title, and its overview', async () => {
    await openHead({
      overview: 'Every session ends at once.\nOn every device.',
    });

    const head = page.getByRole('banner').last();
    await expect.element(head.getByText('TUK-1')).toBeVisible();
    await expect.element(head.getByText('fix', {exact: true})).toBeVisible();
    await expect
      .element(head.getByText('Every session ends at once. On every device.'))
      .toBeVisible();
  });

  it('says Archived beside its key once archived, faint, and offers only to delete it', async () => {
    await openHead({}, 'archived');

    const head = page.getByRole('banner').last();
    const archived = head.getByText('Archived', {exact: true});
    await expect.element(archived).toBeVisible();
    expect(getComputedStyle(archived.element()).color).toBe('rgb(90, 91, 97)');
    expect(await menu()).toEqual(['Delete task…']);
  });

  it('says Cancelled beside its key once cancelled, and offers to restore it, not to edit it', async () => {
    await openHead({}, 'cancelled');

    await expect
      .element(
        page.getByRole('banner').last().getByText('Cancelled', {exact: true}),
      )
      .toBeVisible();
    expect(await menu()).toEqual(['Restore task', 'Archive…', 'Delete task…']);
  });

  it('offers to edit, cancel, archive and delete an open task, not to start it: moving it does', async () => {
    await openHead();

    expect(await menu()).toEqual([
      'Edit task',
      'Cancel task…',
      'Archive…',
      'Delete task…',
    ]);
  });

  it('says nothing beside its key and type while the task is open', async () => {
    await openHead();

    const head = page.getByRole('banner').last();
    expect(head.element().textContent).toBe('TUK-1fixSign out everywhere');
  });

  it('opens in place with what the task has, the title focused', async () => {
    await openHead({
      overview: 'Every session ends',
      scope: [PLACE],
      leftOut: 'The API tokens',
    });

    await editTask();

    await expect
      .element(page.getByRole('heading', {level: 1}))
      .not.toBeInTheDocument();
    await expect
      .element(
        form().getByText('Its agents read the change on their next turn'),
      )
      .toBeVisible();
    await expect
      .element(form().getByLabelText('Title'))
      .toHaveValue('Sign out everywhere');
    await expect.element(form().getByLabelText('Title')).toHaveFocus();
    await expect
      .element(form().getByRole('radio', {name: 'fix'}))
      .toBeChecked();
    await expect
      .element(form().getByLabelText('Overview'))
      .toHaveValue('Every session ends');
    await expect
      .element(form().getByLabelText('Place 1, scope'))
      .toHaveValue('api');
    await expect
      .element(form().getByRole('combobox', {name: 'Place 1, impact'}))
      .toHaveTextContent('High');
    await expect
      .element(form().getByLabelText('Left out'))
      .toHaveValue('The API tokens');
    expect(
      form()
        .getByRole('radio')
        .elements()
        .map(radio => radio.textContent),
    ).toEqual(['feat', 'fix', 'chore', 'docs', 'refactor', 'test']);
  });

  it('saves the title and type, the overview trimmed and the scope, then reads again', async () => {
    const {backend, taskId} = await openHead();

    await editTask();
    await form().getByLabelText('Title').fill('Sign out of every device');
    await form().getByRole('radio', {name: 'feat'}).click();
    await form().getByLabelText('Overview').fill('  No session is left  ');
    await form().getByRole('button', {name: 'Add place'}).click();
    await form().getByLabelText('Place 1, scope').fill('web');
    await form().getByLabelText('Place 1, module').fill('session/');
    await form().getByLabelText('Place 1, changes').fill('Ends them all');
    await form().getByRole('combobox', {name: 'Place 1, impact'}).click();
    await page.getByRole('option', {name: 'Medium'}).click();
    await form().getByLabelText('Left out').fill(' The API tokens ');
    await form().getByRole('button', {name: 'Save'}).click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(updates(backend)).toEqual([
      {
        id: taskId,
        title: 'Sign out of every device',
        type: 'feat',
        overview: 'No session is left',
        scope: [
          {
            scope: 'web',
            module: 'session/',
            changes: 'Ends them all',
            impact: 'medium',
            notes: '',
          },
        ],
        leftOut: 'The API tokens',
        needs: [],
      },
    ]);
    await expect
      .element(page.getByRole('heading', {level: 1}))
      .toHaveTextContent('Sign out of every device');
    await expect.element(page.getByText('feat', {exact: true})).toBeVisible();
    await expect.element(page.getByText('No session is left')).toBeVisible();
  });

  it('can’t save a title of only spaces', async () => {
    await openHead();

    await editTask();
    await form().getByLabelText('Title').fill('  ');

    await expect
      .element(form().getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });

  it('saves nothing on Cancel or Esc, reading as it was', async () => {
    const {backend} = await openHead();

    await editTask();
    await form().getByLabelText('Title').fill('Something else');
    await form().getByRole('button', {name: 'Cancel'}).click();
    await expect.element(form()).not.toBeInTheDocument();

    await editTask();
    await expect
      .element(form().getByLabelText('Title'))
      .toHaveValue('Sign out everywhere');
    await form().getByLabelText('Title').fill('Something else');
    await userEvent.keyboard('{Escape}');

    await expect.element(form()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('heading', {level: 1}))
      .toHaveTextContent('Sign out everywhere');
    expect(updates(backend)).toEqual([]);
  });

  it('says why a save is refused, keeping what was typed, until it closes', async () => {
    const {backend, taskId} = await openHead();

    await editTask();
    await form().getByLabelText('Title').fill('Sign out of every device');
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );
    await form().getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect
      .element(form().getByLabelText('Title'))
      .toHaveValue('Sign out of every device');

    await form().getByRole('button', {name: 'Cancel'}).click();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });
});
