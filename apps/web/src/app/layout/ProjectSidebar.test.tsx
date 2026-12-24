import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useDialogs} from '@/stores/dialogs';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {ProjectSidebar} from './ProjectSidebar';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface Ids {
  projectId: string;
  /** Its tasks' ids, by title. */
  task: Record<string, string>;
}

/**
 * linkhq's sidebar on the page `route` names, at the path `path` gives,
 * with the tasks `titles`, those in `cancelled` cancelled.
 */
async function openSidebar({
  route = '/projects/$projectId/tasks',
  path = ({projectId}) => `/projects/${projectId}/tasks`,
  titles = [],
  cancelled = [],
  seed,
}: {
  route?: string;
  path?: (ids: Ids) => string;
  titles?: string[];
  cancelled?: string[];
  seed?: (b: FakeBackend, ids: Ids) => Promise<unknown>;
} = {}) {
  let ids: Ids = {projectId: '', task: {}};
  const mounted = await renderComponent(async b => {
    const {projectId} = withProject(b);
    ids = {projectId, task: {}};
    for (const title of titles) {
      const task = await b.api.tasks.createTask({
        projectId,
        title,
        type: 'feat',
      });
      ids.task[title] = task.id;
      if (cancelled.includes(title))
        await b.api.tasks.cancelTask({id: task.id});
    }
    await seed?.(b, ids);
    return {
      ui: <ProjectSidebar projectId={projectId} />,
      route,
      path: path(ids),
    };
  });
  return {...mounted, ids};
}

const sidebar = () => page.getByRole('navigation', {name: 'linkhq pages'});
/**
 * Each link in the sidebar, and whether it is lit as the page shown. (A
 * link's own `aria-current` follows the URL, not what the sidebar says.)
 */
const links = () =>
  sidebar()
    .getByRole('link')
    .elements()
    .map(
      link =>
        `${link.getAttribute('aria-label') ?? link.textContent}${link.querySelector('[data-open-fill]') ? ' (open)' : ''}`,
    );

describe('ProjectSidebar', () => {
  it('shows nothing once the project is gone', async () => {
    const {backend, queryClient} = await openSidebar();
    await expect.element(sidebar()).toBeVisible();

    backend.projects.splice(0, 1);
    await queryClient.invalidateQueries();

    await expect.element(sidebar()).not.toBeInTheDocument();
    expect(document.querySelectorAll('nav')).toHaveLength(0);
  });

  it('shows the project by name alone, and how many tasks are on its board, but not its chats', async () => {
    await openSidebar({
      titles: ['Google auth', 'Short links'],
      seed: ({api}, {projectId}) =>
        api.sessions.createProjectSession({projectId}),
    });

    await expect.element(sidebar().getByText('linkhq')).toBeVisible();
    // No branch: the agent picks where each task starts.
    await expect
      .element(sidebar().getByText('dev', {exact: true}))
      .not.toBeInTheDocument();
    // The chat's switcher lists the chats.
    expect(links().slice(0, 3)).toEqual([
      'List',
      'Board, 2 (open)',
      'Overview',
    ]);
    await expect.element(sidebar().getByText('Chats')).not.toBeInTheDocument();
  });

  it('counts neither a cancelled task nor one in Done on the board', async () => {
    await openSidebar({
      titles: ['Google auth', 'Old idea', 'Short links', 'Dark mode'],
      cancelled: ['Old idea'],
      seed: async (b, {task}) => {
        const done = b.columns.find(c => c.name === 'Done')!;
        b.changeTask(task['Short links']!, {columnId: done.id});
      },
    });

    expect(links()[1]).toBe('Board, 2 (open)');
  });

  it('marks the project’s page shown', async () => {
    await openSidebar({
      route: '/projects/$projectId/facts',
      path: ({projectId}) => `/projects/${projectId}/facts`,
    });

    expect(links()).toEqual([
      'List',
      'Board',
      'Overview',
      'Facts (open)',
      'Labels',
      'Folders, 1',
      'Env, 1',
      'Files',
    ]);
  });

  it('puts the list above the board under Tasks, which folds', async () => {
    await openSidebar({
      route: '/projects/$projectId/list',
      path: ({projectId}) => `/projects/${projectId}/list`,
    });
    const tasks = sidebar().getByRole('button', {name: 'Tasks', exact: true});

    expect(links().slice(0, 2)).toEqual(['List (open)', 'Board']);
    await tasks.click();

    await expect.poll(() => links()[0]).toBe('Overview');
  });

  it('counts the facts, labels and folders, again as soon as an agent adds one', async () => {
    const {backend, ids} = await openSidebar({
      seed: async ({api}, {projectId}) => {
        await api.projects.updateProject({
          id: projectId,
          folders: ['W:\\work\\docs'],
        });
        await api.projects.facts.setFact({
          projectId,
          key: 'people.will',
          label: 'Will',
          value: 'Product owner',
        });
      },
    });
    const {projectId} = ids;
    expect(links().slice(2)).toEqual([
      'Overview',
      'Facts, 1',
      'Labels',
      'Folders, 2',
      'Env, 1',
      'Files',
    ]);

    // As an agent's tools do: the change is made, then told.
    await backend.api.projects.labels.addLabel({projectId, name: 'api'});
    await backend.api.projects.facts.setFact({
      projectId,
      key: 'people.josh',
      label: 'Josh',
      value: 'Deploys',
    });
    backend.detailsChanged(projectId);

    await expect
      .poll(() => links().slice(2))
      .toEqual([
        'Overview',
        'Facts, 2',
        'Labels, 1',
        'Folders, 2',
        'Env, 1',
        'Files',
      ]);
  });

  it('counts Default among the envs, and the files', async () => {
    await openSidebar({
      seed: async ({api}, {projectId}) => {
        await api.projects.envs.addEnv({projectId, name: 'Local'});
        await api.projects.files.addFile({projectId, path: 'app.key'});
      },
    });

    expect(links().slice(-2)).toEqual(['Env, 2', 'Files, 1']);
  });

  it('counts the board again as a task moves, on a page that doesn’t show it', async () => {
    const {backend, ids} = await openSidebar({
      titles: ['Google auth', 'Short links'],
      route: '/projects/$projectId/facts',
      path: ({projectId}) => `/projects/${projectId}/facts`,
    });
    expect(links()[1]).toBe('Board, 2');

    backend.changeTask(ids.task['Google auth']!, {
      columnId: backend.columns.find(c => c.name === 'Done')!.id,
    });

    await expect.poll(() => links()[1]).toBe('Board, 1');
  });

  it('lists only the tasks being planned or worked on, under Active tasks', async () => {
    await openSidebar({
      titles: ['Google auth', 'Old idea', 'Short links'],
      cancelled: ['Old idea'],
    });

    expect(
      sidebar()
        .getByRole('button', {name: /^LIN-/})
        .elements()
        .map(task => task.getAttribute('aria-label')),
    ).toEqual(['LIN-1 Google auth', 'LIN-3 Short links']);
  });

  it('lists a cancelled task too, faint, while its page is open', async () => {
    await openSidebar({
      titles: ['Google auth', 'Old idea', 'Older idea'],
      cancelled: ['Old idea', 'Older idea'],
      route: '/projects/$projectId/tasks/$taskId/',
      path: ({projectId, task}) =>
        `/projects/${projectId}/tasks/${task['Old idea']}`,
    });

    const tasks = sidebar().getByRole('button', {name: /^LIN-/});
    expect(
      tasks.elements().map(task => task.getAttribute('aria-label')),
    ).toEqual(['LIN-1 Google auth', 'LIN-2 Old idea']);
    const colour = (text: string) =>
      getComputedStyle(sidebar().getByText(text, {exact: true}).element())
        .color;
    // As faint as the keys are; an active one isn't.
    expect(colour('Old idea')).toBe(colour('LIN-2'));
    expect(colour('Google auth')).not.toBe(colour('LIN-1'));
  });

  it('shows no Active tasks while none is active', async () => {
    await openSidebar({titles: ['Old idea'], cancelled: ['Old idea']});

    await expect
      .element(sidebar().getByText('Active tasks'))
      .not.toBeInTheDocument();
    await expect.element(sidebar().getByText('Project')).toBeVisible();
  });

  it('opens the one active task to its pages', async () => {
    await openSidebar({titles: ['Google auth']});

    expect(links().slice(8)).toEqual(['Task', 'Changes']);
  });

  it('counts the files the task changed on its Changes, and links to them', async () => {
    const {ids} = await openSidebar({
      titles: ['Google auth'],
      seed: async (b, {task}) => {
        b.setDiff(
          task['Google auth']!,
          [
            'diff --git a/src/auth.ts b/src/auth.ts',
            '@@ -1 +1 @@',
            '-a',
            '+b',
            'diff --git a/src/login.tsx b/src/login.tsx',
            '@@ -1 +1 @@',
            '-c',
            '+d',
          ].join('\n'),
        );
      },
    });

    await expect
      .element(sidebar().getByRole('link', {name: 'Changes, 2'}))
      .toHaveAttribute(
        'href',
        `/projects/${ids.projectId}/tasks/${ids.task['Google auth']}/changes`,
      );
  });

  it('shows no count on Changes while the task has changed nothing', async () => {
    await openSidebar({titles: ['Google auth']});

    const changes = sidebar().getByRole('link', {name: 'Changes'});
    await expect.element(changes).toBeVisible();
    expect(changes.element().textContent).toBe('Changes');
    expect(changes.element().getAttribute('aria-label')).toBeNull();
  });

  it('opens the task whose Changes are shown, with its Changes marked', async () => {
    await openSidebar({
      titles: ['Google auth', 'Short links'],
      route: '/projects/$projectId/tasks/$taskId/changes',
      path: ({projectId, task}) =>
        `/projects/${projectId}/tasks/${task['Short links']}/changes`,
    });

    expect(links().slice(8)).toEqual(['Task', 'Changes (open)']);
    await expect
      .element(sidebar().getByRole('button', {name: 'LIN-1 Google auth'}))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('opens the task whose page is shown, with it marked, and leaves the others shut', async () => {
    await openSidebar({
      titles: ['Google auth', 'Short links'],
      route: '/projects/$projectId/tasks/$taskId/',
      path: ({projectId, task}) =>
        `/projects/${projectId}/tasks/${task['Short links']}`,
    });

    expect(links().slice(8)).toEqual(['Task (open)', 'Changes']);
    await expect
      .element(sidebar().getByRole('button', {name: 'LIN-2 Short links'}))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(sidebar().getByRole('button', {name: 'LIN-1 Google auth'}))
      .toHaveAttribute('aria-expanded', 'false');
  });

  it('marks the task’s page on one of its work items’ pages', async () => {
    await openSidebar({
      titles: ['Google auth', 'Short links'],
      route: '/projects/$projectId/tasks/$taskId/items/$number',
      path: ({projectId, task}) =>
        `/projects/${projectId}/tasks/${task['Google auth']}/items/3`,
    });

    expect(links().slice(8)).toEqual(['Task (open)', 'Changes']);
  });

  it('marks the task’s page on the page of a place in its scope', async () => {
    await openSidebar({
      titles: ['Google auth', 'Short links'],
      route: '/projects/$projectId/tasks/$taskId/scope/$place',
      path: ({projectId, task}) =>
        `/projects/${projectId}/tasks/${task['Google auth']}/scope/1`,
    });

    expect(links().slice(8)).toEqual(['Task (open)', 'Changes']);
  });

  it('opens a New task dialog for the project', async () => {
    const {ids} = await openSidebar();

    await sidebar().getByRole('button', {name: 'New task'}).click();

    expect(useDialogs.getState().newTaskFor).toBe(ids.projectId);
  });
});
