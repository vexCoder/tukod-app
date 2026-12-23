import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {type Mounted, renderComponent} from '@/testing/render-component';
import {useDialogs} from '@/stores/dialogs';
import {NewTaskDialog} from './NewTaskDialog';

const dialog = () => page.getByRole('dialog', {name: 'New task'});
const title = () => dialog().getByLabelText('Title');
const addTask = () => dialog().getByRole('button', {name: 'Add task'});

/** The dialog alone, at `where` (its project's board by default), with linkhq as `seed` leaves it. */
async function mountDialog(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown> | void,
  where?: (projectId: string) => Omit<Mounted, 'ui'>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return {
      ui: <NewTaskDialog />,
      ...(where?.(projectId) ?? {
        route: '/projects/$projectId/tasks',
        path: `/projects/${projectId}/tasks`,
      }),
    };
  });
  return {...mounted, projectId};
}

const created = (backend: FakeBackend) =>
  backend.calls
    .filter(call => call.path === 'tasks.createTask')
    .map(call => call.input);

describe('NewTaskDialog', () => {
  it('shows nothing until the dialogs’ store opens it for a project', async () => {
    const {projectId} = await mountDialog();

    expect(dialog().elements()).toEqual([]);
    useDialogs.getState().openNewTask(projectId);

    await expect.element(dialog()).toBeVisible();
    await expect.element(title()).toHaveValue('');
  });

  it('names the key the task becomes: one past the project’s highest task number', async () => {
    const {projectId} = await mountDialog(async (b, projectId) => {
      const tasks = [];
      for (const name of ['One', 'Two', 'Three']) {
        tasks.push(
          await b.api.tasks.createTask({projectId, title: name, type: 'feat'}),
        );
      }
      await b.api.tasks.deleteTask({id: tasks[2]!.id});
      await b.api.tasks.deleteTask({id: tasks[0]!.id});
    });

    useDialogs.getState().openNewTask(projectId);

    await expect
      .element(dialog().getByText('It becomes LIN-3, in its own worktree.'))
      .toBeVisible();
  });

  it('asks for no env or file while there is only the project’s own', async () => {
    const {projectId} = await mountDialog(async (b, projectId) => {
      await b.api.projects.files.addFile({projectId, path: 'app.key'});
    });
    useDialogs.getState().openNewTask(projectId);

    await expect.element(title()).toBeVisible();
    expect(dialog().getByRole('combobox').elements()).toEqual([]);
  });

  it('gives the task the env and the versions picked, each Default until then', async () => {
    const {backend, projectId} = await mountDialog(async (b, projectId) => {
      const {envs, files} = b.api.projects;
      await envs.addEnv({projectId, name: 'Local'});
      b.disk.set('W:\\test.key', 'test');
      for (const path of ['app.key', 'other.key']) {
        const {id: fileId} = await files.addFile({projectId, path});
        await files.addVersion({
          fileId,
          name: 'Test',
          source: {upload: 'W:\\test.key'},
        });
      }
    });
    useDialogs.getState().openNewTask(projectId);
    const field = (name: string) =>
      dialog().getByRole('combobox', {name, exact: true});
    await expect.element(field('Env')).toHaveTextContent('Default');
    await expect.element(field('other.key')).toHaveTextContent('Default');

    await field('Env').click();
    await page.getByRole('option', {name: 'Local'}).click();
    await field('app.key').click();
    await page.getByRole('option', {name: 'Test'}).click();
    await title().fill('Google auth');
    await addTask().click();

    await expect.poll(() => created(backend)).toHaveLength(1);
    const [env] = backend.envs;
    const [version] = backend.versions;
    expect(created(backend)[0]).toMatchObject({
      envId: env!.id,
      files: [{fileId: version!.fileId, versionId: version!.id}],
    });
  });

  it('can’t add a task until its title has more than spaces', async () => {
    const {projectId} = await mountDialog();
    useDialogs.getState().openNewTask(projectId);

    await expect.element(addTask()).toBeDisabled();
    await title().fill('   ');
    await expect.element(addTask()).toBeDisabled();
    await title().fill(' Google auth');

    await expect.element(addTask()).toBeEnabled();
  });

  it('leaves out a goal and scope of only spaces', async () => {
    const {backend, projectId} = await mountDialog();
    useDialogs.getState().openNewTask(projectId);

    await title().fill('Google auth');
    await dialog().getByLabelText('Goal').fill('  ');
    await dialog().getByLabelText('Scope').fill(' ');
    await addTask().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(created(backend)).toEqual([
      {projectId, title: 'Google auth', type: 'feat'},
    ]);
    expect(useDialogs.getState().newTaskFor).toBeNull();
  });

  it('makes a task of the type picked, its goal and scope trimmed, asking for no workflow', async () => {
    const {backend, projectId} = await mountDialog();
    useDialogs.getState().openNewTask(projectId);

    await title().fill('Sign-out');
    expect(dialog().getByRole('combobox').elements()).toEqual([]);
    await dialog().getByRole('radio', {name: 'fix'}).click();
    await dialog().getByLabelText('Goal').fill(' People can sign out ');
    await dialog().getByLabelText('Scope').fill(' Not the web app ');
    await addTask().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(created(backend)).toEqual([
      {
        projectId,
        title: 'Sign-out',
        type: 'fix',
        goal: 'People can sign out',
        scope: 'Not the web app',
      },
    ]);
  });

  it('opens the new task’s page when added from another project’s board', async () => {
    let other = '';
    const {backend, history, projectId} = await mountDialog(
      b => {
        other = withProject(b, 'tukod').projectId;
      },
      () => ({
        route: '/projects/$projectId/tasks',
        path: `/projects/${other}/tasks`,
      }),
    );
    useDialogs.getState().openNewTask(projectId);

    await title().fill('Google auth');
    await userEvent.keyboard('{Enter}');

    await expect.element(dialog()).not.toBeInTheDocument();
    const [task] = backend.tasks;
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${task!.id}`);
  });

  it('stays on the project’s board when added there', async () => {
    const {backend, history, projectId} = await mountDialog();
    useDialogs.getState().openNewTask(projectId);

    await title().fill('Google auth');
    await addTask().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.tasks).toHaveLength(1);
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
  });

  it('says why the task can’t be made, then clears it once it can', async () => {
    const {backend, projectId} = await mountDialog(b => {
      b.repos[0]!.branches.splice(0);
    });
    useDialogs.getState().openNewTask(projectId);

    await title().fill('First commit');
    await addTask().click();
    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent(
        'There is no branch "dev" to make the task\'s worktree from. A new repo has none until its first commit.',
      );
    expect(useDialogs.getState().newTaskFor).toBe(projectId);

    backend.repos[0]!.branches.push('dev');
    await addTask().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.tasks).toMatchObject([{title: 'First commit'}]);
  });

  it('starts empty each time it opens, and afresh for another project', async () => {
    let other = '';
    const {projectId} = await mountDialog(b => {
      other = withProject(b, 'tukod').projectId;
    });
    useDialogs.getState().openNewTask(projectId);
    await title().fill('Half a thought');

    useDialogs.getState().openNewTask(other);

    await expect
      .element(dialog().getByText('It becomes TUK-1, in its own worktree.'))
      .toBeVisible();
    await expect.element(title()).toHaveValue('');
    await title().fill('Another thought');
    await userEvent.keyboard('{Escape}');
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(useDialogs.getState().newTaskFor).toBeNull();

    useDialogs.getState().openNewTask(other);

    await expect.element(title()).toHaveValue('');
  });
});
