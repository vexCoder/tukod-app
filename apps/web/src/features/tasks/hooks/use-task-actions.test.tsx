import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {MoreMenu} from '@tukod/ui';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useTask} from '../api/tasks';
import {callsTo} from '../testing/seed';
import {useTaskActions} from './use-task-actions';

const MENU = "TUK-1's actions";

/** The task as the cache keeps it, with its menu and the dialogs it opens. */
function Actions({taskId, onEdit}: {taskId: string; onEdit?: () => void}) {
  const {data: task} = useTask(taskId);
  if (!task) return <p>The task is gone</p>;
  return <Menu task={task} onEdit={onEdit} />;
}

function Menu({
  task,
  onEdit,
}: {
  task: NonNullable<ReturnType<typeof useTask>['data']>;
  onEdit?: (() => void) | undefined;
}) {
  const actions = useTaskActions(task, onEdit ? {onEdit} : {});
  return (
    <>
      <p>
        {task.cancelledAt !== null
          ? 'Cancelled'
          : task.approvedAt !== null
            ? 'Approved'
            : 'Open'}
      </p>
      <MoreMenu label={MENU} actions={actions.items} />
      {actions.dialogs}
    </>
  );
}

/** TUK-1, open or cancelled, its menu shown at `path` under `route`. */
async function openActions({
  cancelled = false,
  approved = false,
  onEdit,
  route = '/',
  path,
}: {
  cancelled?: boolean;
  approved?: boolean;
  onEdit?: () => void;
  route?: string;
  path?: (ids: {projectId: string; taskId: string}) => string;
} = {}) {
  let ids = {projectId: '', taskId: ''};
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const {projectId} = withProject(backend, 'tukod');
    const task = await backend.api.tasks.createTask({
      projectId,
      title: 'Sign out everywhere',
      type: 'fix',
    });
    if (cancelled) await backend.api.tasks.cancelTask({id: task.id});
    if (approved) backend.approve(task.id);
    ids = {projectId, taskId: task.id};
    return {
      ui: <Actions taskId={task.id} onEdit={onEdit} />,
      route,
      ...(path && {path: path(ids)}),
    };
  });
  await expect.element(page.getByRole('button', {name: MENU})).toBeVisible();
  return {...mounted, ...ids};
}

const choose = async (label: string) => {
  await page.getByRole('button', {name: MENU}).click();
  await page.getByRole('menuitem', {name: label}).click();
};
const entries = () =>
  page
    .getByRole('menuitem')
    .elements()
    .map(item => item.textContent);

describe('useTaskActions', () => {
  it('offers an open task Edit task, Cancel task… and Remove task…, and no approving: moving it to Done does that', async () => {
    const onEdit = vi.fn<() => void>();
    await openActions({onEdit});

    await page.getByRole('button', {name: MENU}).click();
    await expect
      .poll(entries)
      .toEqual(['Edit task', 'Cancel task…', 'Remove task…']);
    await page.getByRole('menuitem', {name: 'Edit task'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('leaves out Edit task where nothing edits it', async () => {
    await openActions();

    await page.getByRole('button', {name: MENU}).click();

    await expect.poll(entries).toEqual(['Cancel task…', 'Remove task…']);
  });

  it('offers a cancelled task only Restore task and Remove task…', async () => {
    await openActions({cancelled: true, onEdit: () => {}});

    await page.getByRole('button', {name: MENU}).click();

    await expect.poll(entries).toEqual(['Restore task', 'Remove task…']);
  });

  it('offers an approved task only Remove task…', async () => {
    await openActions({approved: true, onEdit: () => {}});

    await page.getByRole('button', {name: MENU}).click();

    await expect.poll(entries).toEqual(['Remove task…']);
  });

  it('asks before cancelling, and keeps the task when told to', async () => {
    const {backend, taskId} = await openActions();

    await choose('Cancel task…');
    const dialog = page.getByRole('alertdialog', {name: 'Cancel TUK-1?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Cancel TUK-1?Its agents stop their turns.The task is kept, with its folder, and you can restore it.Nothing on its branch is lost.Keep itEscCancel taskEnter',
      );
    // The dialog takes the focus from the menu that opened it.
    await expect
      .poll(() => dialog.element().contains(document.activeElement))
      .toBe(true);
    await dialog.getByRole('button', {name: 'Keep it'}).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([]);
    await choose('Cancel task…');
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    await expect
      .element(page.getByText('Cancelled', {exact: true}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([{id: taskId}]);
    await expect
      .element(page.getByRole('alertdialog', {name: 'Cancel TUK-1?'}))
      .not.toBeInTheDocument();
  });

  it('restores a cancelled task at once, asking nothing', async () => {
    const {backend, taskId} = await openActions({cancelled: true});

    await choose('Restore task');

    await expect.element(page.getByText('Open', {exact: true})).toBeVisible();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('asks before removing, saying what goes and what stays', async () => {
    const {backend, taskId} = await openActions();

    await choose('Remove task…');
    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-1?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Remove TUK-1?Its folder goes, with every change in it, and so do its questions, milestones, goals and work items.Its branches stay.Cancel it insteadKeep itEscRemove taskEnter',
      );
    await dialog.getByRole('button', {name: 'Remove task'}).click();

    await expect.element(page.getByText('The task is gone')).toBeVisible();
    expect(callsTo(backend, 'tasks.removeTask')).toEqual([{id: taskId}]);
  });

  it('offers to cancel instead while removing an open task', async () => {
    const {backend} = await openActions();

    await choose('Remove task…');
    await page.getByRole('button', {name: 'Cancel it instead'}).click();

    await expect
      .element(page.getByRole('alertdialog', {name: 'Cancel TUK-1?'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('alertdialog', {name: 'Remove TUK-1?'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.removeTask')).toEqual([]);
  });

  it('offers no cancelling instead once the task is cancelled', async () => {
    await openActions({cancelled: true});

    await choose('Remove task…');

    await expect
      .element(page.getByRole('alertdialog', {name: 'Remove TUK-1?'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Cancel it instead'}))
      .not.toBeInTheDocument();
  });

  it('says why a removal was refused, and keeps asking', async () => {
    const {backend} = await openActions();
    backend.api.tasks.removeTask = async () => {
      await new Promise(resolve => setTimeout(resolve, 0));
      throw new Error('Its worktree is in use.');
    };

    await choose('Remove task…');
    await page.getByRole('button', {name: 'Remove task', exact: true}).click();

    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-1?'});
    await expect
      .element(dialog.getByRole('alert'))
      .toHaveTextContent('Its worktree is in use.');
    await expect.element(page.getByText('Open', {exact: true})).toBeVisible();
  });

  it('goes to the project’s board once the task shown is removed', async () => {
    const {history, projectId} = await openActions({
      route: '/projects/$projectId/tasks/$taskId',
      path: ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}`,
    });

    await choose('Remove task…');
    await page.getByRole('button', {name: 'Remove task', exact: true}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks`);
  });

  it('stays where it is once a task not shown is removed', async () => {
    // Another task's page is the one shown.
    const {history, projectId} = await openActions({
      route: '/projects/$projectId/tasks/$taskId',
      path: ({projectId}) => `/projects/${projectId}/tasks/task-other`,
    });

    await choose('Remove task…');
    await page.getByRole('button', {name: 'Remove task', exact: true}).click();

    await expect.element(page.getByText('The task is gone')).toBeVisible();
    expect(history.location.pathname).toBe(
      `/projects/${projectId}/tasks/task-other`,
    );
  });
});
