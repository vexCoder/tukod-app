import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {MoreMenu} from '@tukod/ui';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useTask} from '../api/tasks';
import {held} from '@/testing/held';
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
        {task.archivedAt !== null
          ? 'Archived'
          : task.cancelledAt !== null
            ? 'Cancelled'
            : (task.cleaning?.error ?? 'Open')}
      </p>
      <MoreMenu label={MENU} actions={actions.items} />
      {actions.dialogs}
    </>
  );
}

/** TUK-1, open, cancelled or archived, its menu shown at `path` under `route`. */
async function openActions({
  cancelled = false,
  archived = false,
  seed,
  onEdit,
  route = '/',
  path,
}: {
  cancelled?: boolean;
  archived?: boolean;
  seed?: (backend: FakeBackend, taskId: string) => unknown;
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
    if (archived) backend.archive(task.id);
    await seed?.(backend, task.id);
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
  it('offers an open task Edit task, Cancel task…, Archive… and Delete task…', async () => {
    const onEdit = vi.fn<() => void>();
    await openActions({onEdit});

    await page.getByRole('button', {name: MENU}).click();
    await expect
      .poll(entries)
      .toEqual(['Edit task', 'Cancel task…', 'Archive…', 'Delete task…']);
    await page.getByRole('menuitem', {name: 'Edit task'}).click();

    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('leaves out Edit task where nothing edits it', async () => {
    await openActions();

    await page.getByRole('button', {name: MENU}).click();

    await expect
      .poll(entries)
      .toEqual(['Cancel task…', 'Archive…', 'Delete task…']);
  });

  it('offers a cancelled task Restore task, Archive… and Delete task…', async () => {
    await openActions({cancelled: true, onEdit: () => {}});

    await page.getByRole('button', {name: MENU}).click();

    await expect
      .poll(entries)
      .toEqual(['Restore task', 'Archive…', 'Delete task…']);
  });

  it('offers an archived task only Delete task…', async () => {
    await openActions({archived: true, onEdit: () => {}});

    await page.getByRole('button', {name: MENU}).click();

    await expect.poll(entries).toEqual(['Delete task…']);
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

  it('asks before archiving, saying what goes and what stays', async () => {
    const {backend, taskId} = await openActions();

    await choose('Archive…');
    const dialog = page.getByRole('alertdialog', {name: 'Archive TUK-1?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Archive TUK-1?It leaves the board, and its folder goes.Its history and branch stay. It’s in the list, under Archived.Keep itEscArchiveEnter',
      );
    expect(callsTo(backend, 'tasks.archiveTask')).toEqual([]);
    await dialog.getByRole('button', {name: 'Archive'}).click();

    await expect
      .element(page.getByText('Archived', {exact: true}))
      .toBeVisible();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.archiveTask')).toEqual([{id: taskId}]);
  });

  it('asks before deleting, saying what would be lost, who stops and what stays', async () => {
    const {backend, taskId} = await openActions({
      seed: (b, id) => {
        b.setStatus(b.addAgentSession(id).id, 'working');
        b.leftovers.set(id, {
          uncommitted: ['a.ts', 'b.ts'],
          commitsOnNoBranch: ['a41c7e2'.padEnd(40, '0')],
        });
      },
    });

    await choose('Delete task…');
    const dialog = page.getByRole('alertdialog', {name: 'Delete TUK-1?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete TUK-1?Its folder and its whole history go. This can’t be undone.2 files aren’t committed, and commit a41c7e2 is on no branch. They’d be lost.Its branch stays.Build is still working. It stops first.Archive it insteadKeep itEscDelete taskEnter',
      );
    await expect
      .element(dialog.getByText('a41c7e2', {exact: true}))
      .toBeVisible();
    await dialog.getByRole('button', {name: 'Delete task'}).click();

    await expect.element(page.getByText('The task is gone')).toBeVisible();
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([{id: taskId}]);
  });

  it('says what would be lost before it goes on, when agreed to before tukod had looked', async () => {
    const {backend, taskId} = await openActions();
    const looked = held();
    backend.api.tasks.board.wouldLose = async () => {
      await looked.promise;
      return {uncommitted: ['a.ts'], commitsOnNoBranch: [], working: []};
    };

    await choose('Delete task…');
    const dialog = page.getByRole('alertdialog', {name: 'Delete TUK-1?'});
    await dialog.getByRole('button', {name: 'Delete task'}).click();
    looked.resolve();

    await expect
      .element(dialog.getByText('1 file isn’t committed. It’d be lost.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([]);
    await dialog.getByRole('button', {name: 'Delete task'}).click();
    await expect
      .poll(() => callsTo(backend, 'tasks.deleteTask'))
      .toEqual([{id: taskId}]);
  });

  it('says so when tukod couldn’t look for what would be lost', async () => {
    const {backend} = await openActions();
    backend.api.tasks.board.wouldLose = async () => {
      await Promise.resolve();
      throw new Error('git is missing.');
    };

    await choose('Archive…');

    await expect
      .element(
        page
          .getByRole('alertdialog')
          .getByText(
            'tukod couldn’t look for what isn’t committed: git is missing.',
          ),
      )
      .toBeVisible();
  });

  it('offers to archive instead while deleting', async () => {
    const {backend} = await openActions();

    await choose('Delete task…');
    await page.getByRole('button', {name: 'Archive it instead'}).click();

    await expect
      .element(page.getByRole('alertdialog', {name: 'Archive TUK-1?'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('alertdialog', {name: 'Delete TUK-1?'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([]);
  });

  it('leaves the task open, saying why, when its folder can’t go', async () => {
    const {backend} = await openActions();
    backend.cleanFails = 'A program is using its folder.';

    await choose('Archive…');
    await page.getByRole('button', {name: 'Archive', exact: true}).click();

    await expect
      .element(page.getByText('A program is using its folder.'))
      .toBeVisible();
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
  });

  it('goes to the project’s board at once when the task shown is deleted', async () => {
    const {backend, history, projectId} = await openActions({
      route: '/projects/$projectId/tasks/$taskId',
      path: ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}`,
    });
    const going = held();
    backend.cleanHeld = going.promise;

    await choose('Delete task…');
    await page.getByRole('button', {name: 'Delete task', exact: true}).click();

    // Its folder is still going.
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks`);
    going.resolve();
  });

  it('stays on the task’s page when it is archived', async () => {
    const {history, projectId, taskId} = await openActions({
      route: '/projects/$projectId/tasks/$taskId',
      path: ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}`,
    });

    await choose('Archive…');
    await page.getByRole('button', {name: 'Archive', exact: true}).click();

    await expect
      .element(page.getByText('Archived', {exact: true}))
      .toBeVisible();
    expect(history.location.pathname).toBe(
      `/projects/${projectId}/tasks/${taskId}`,
    );
  });

  it('stays where it is once a task not shown is deleted', async () => {
    // Another task's page is the one shown.
    const {history, projectId} = await openActions({
      route: '/projects/$projectId/tasks/$taskId',
      path: ({projectId}) => `/projects/${projectId}/tasks/task-other`,
    });

    await choose('Delete task…');
    await page.getByRole('button', {name: 'Delete task', exact: true}).click();

    await expect.element(page.getByText('The task is gone')).toBeVisible();
    expect(history.location.pathname).toBe(
      `/projects/${projectId}/tasks/task-other`,
    );
  });
});
