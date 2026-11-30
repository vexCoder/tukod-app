import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useDialogs} from '@/stores/dialogs';
import {TasksScreen} from './TasksScreen';

// Wide enough for the bar's filters and a row's meta.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const bar = () => page.getByRole('banner', {name: 'Window bar'});

/** The Tasks list alone, for linkhq as `seed` leaves it. */
async function mountTasks(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return {
      ui: <TasksScreen projectId={projectId} />,
      route: '/projects/$projectId/tasks',
      path: `/projects/${projectId}/tasks`,
    };
  });
  await expect
    .element(bar().getByRole('heading', {level: 1, name: 'Tasks'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** Three tasks: Google auth and Workflow docs being planned, An old idea cancelled. */
async function threeTasks(b: FakeBackend, projectId: string) {
  const make = (title: string, type: 'feat' | 'docs' | 'chore') =>
    b.api.tasks.createTask({projectId, title, type});
  await make('Google auth', 'feat');
  const docs = await make('Workflow docs', 'docs');
  const old = await make('An old idea', 'chore');
  await b.api.tasks.cancelTask({id: old.id});
  return {docs};
}

const groups = () =>
  page
    .getByRole('button', {name: /, \d+$/})
    .elements()
    .map(b => b.getAttribute('aria-label'));

const rows = () =>
  page
    .getByRole('link')
    .elements()
    .map(a => a.textContent);

describe('TasksScreen', () => {
  it('shows the way to a first task while the project has none, with no filters', async () => {
    const {projectId} = await mountTasks();

    await expect
      .element(page.getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    expect(bar().getByRole('button', {name: /^Type/}).elements()).toEqual([]);
    expect(
      bar()
        .getByRole('button', {name: /^Status/})
        .elements(),
    ).toEqual([]);
    // Only the empty state's: the window bar has no + of its own.
    const buttons = page.getByRole('button', {name: 'New task'});
    expect(buttons.elements()).toHaveLength(1);
    await buttons.click();

    expect(useDialogs.getState().newTaskFor).toBe(projectId);
  });

  it('has no New task on its window bar: the sidebar’s + makes one', async () => {
    await mountTasks(threeTasks);

    await expect.element(bar().getByText('Tasks')).toBeVisible();
    await expect
      .element(bar().getByRole('button', {name: 'New task'}))
      .not.toBeInTheDocument();
  });

  it('groups the tasks by status, newest first, with Cancelled closed', async () => {
    await mountTasks(threeTasks);

    await expect.poll(groups).toEqual(['Planning, 2', 'Cancelled, 1']);
    expect(rows()).toEqual(['Workflow docs', 'Google auth']);
    await expect.element(bar().getByText('3', {exact: true})).toBeVisible();
  });

  it('counts only the tasks the filters let through, and says when none is left', async () => {
    await mountTasks(threeTasks);

    await bar().getByRole('button', {name: /^Type/}).click();
    await page.getByRole('option', {name: 'docs'}).click();
    await userEvent.keyboard('{Escape}');

    await expect.poll(rows).toEqual(['Workflow docs']);
    await expect.element(bar().getByText('1', {exact: true})).toBeVisible();
    await bar()
      .getByRole('button', {name: /^Status/})
      .click();
    await page.getByRole('option', {name: 'Cancelled'}).click();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByText('No tasks match these filters.'))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    // The groups fade out as they go, so the check waits for them to leave.
    await expect.poll(groups).toEqual([]);
  });

  it('shows on each row what its watcher found: its first open question', async () => {
    await mountTasks(async (b, projectId) => {
      const {docs} = await threeTasks(b, projectId);
      await b.api.tasks.questions.askQuestion({
        taskId: docs.id,
        text: 'Which pages should it cover?',
      });
    });

    const row = page.getByRole('link', {name: 'Workflow docs'});
    await expect
      .poll(() => row.element().parentElement?.textContent)
      .toBe('LIN-2Workflow docsQ1Which pages should it cover?docsnow');
  });
});
