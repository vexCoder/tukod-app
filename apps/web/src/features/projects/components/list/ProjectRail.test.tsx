import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useDialogs} from '@/stores/dialogs';
import {usePlaces} from '@/stores/places';
import {useProjectEditor} from '@/stores/project-editor';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {activityOf, ProjectRail} from './ProjectRail';

const rail = () => page.getByRole('navigation', {name: 'Projects'});
/**
 * What each of the rail's slots is called, and whether it is lit as open:
 * a project by the bar beside its badge, a button by its filled badge. (A
 * link's own `aria-current` follows the URL, not what the rail says.)
 */
const slots = () =>
  [...rail().element().querySelectorAll('a, button')].map(slot => {
    const lit =
      slot.querySelector(':scope > span[aria-hidden]') !== null ||
      slot.querySelector(':scope > span.bg-hover') !== null;
    return `${slot.getAttribute('aria-label')}${lit ? ' (open)' : ''}`;
  });

/** The rail at `path`, under `route`, over linkhq and pixel. */
async function openRail({
  route = '/projects/$projectId/tasks',
  path,
  open,
  seed,
}: {
  route?: string;
  path?: (ids: {linkhq: string; pixel: string}) => string;
  open?: 'linkhq' | 'pixel';
  seed?: (b: FakeBackend, ids: {linkhq: string; pixel: string}) => unknown;
} = {}) {
  let ids = {linkhq: '', pixel: ''};
  const mounted = await renderComponent(async b => {
    ids = {
      linkhq: withProject(b, 'linkhq').projectId,
      pixel: withProject(b, 'pixel').projectId,
    };
    await seed?.(b, ids);
    return {
      ui: <ProjectRail openProjectId={open && ids[open]} />,
      route,
      path: path?.(ids) ?? '/projects/elsewhere/tasks',
    };
  });
  await expect.element(rail()).toBeVisible();
  return {...mounted, ids};
}

describe('activityOf', () => {
  it('is nothing while no chat works or waits', () => {
    expect(activityOf([])).toBeUndefined();
    expect(activityOf([{status: 'idle'}])).toBeUndefined();
  });

  it('is working while a chat works', () => {
    expect(activityOf([{status: 'idle'}, {status: 'working'}])).toBe('working');
  });

  it('is needs-you while a chat waits on you, over one that works', () => {
    expect(activityOf([{status: 'working'}, {status: 'waiting'}])).toBe(
      'needs-you',
    );
  });
});

describe('ProjectRail', () => {
  it('shows each project, the open one lit, then Add project, Workflows and Settings', async () => {
    await openRail({open: 'pixel'});

    expect(slots()).toEqual([
      'linkhq',
      'pixel (open)',
      'Add project',
      'Workflows',
      'Settings',
    ]);
  });

  it('has a way home in the projects’ place while there is none', async () => {
    const {history} = await renderComponent(() => ({
      ui: <ProjectRail />,
      route: '/settings',
    }));
    await expect.element(rail()).toBeVisible();
    expect(slots()).toEqual([
      'Home',
      'Add project',
      'Workflows',
      'Settings (open)',
    ]);

    await rail().getByRole('link', {name: 'Home'}).click();

    await expect.poll(() => history.location.pathname).toBe('/');
  });

  it('opens a project from its badge', async () => {
    const {history, ids} = await openRail();

    await rail().getByRole('link', {name: 'pixel'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${ids.pixel}`);
  });

  it('marks what a project’s chats are doing on its badge', async () => {
    await openRail({
      seed: (b, ids) => {
        void b.api.sessions
          .createProjectSession({projectId: ids.pixel})
          .then(chat => b.setStatus(chat.id, 'waiting'));
      },
    });

    await expect
      .element(rail().getByRole('link', {name: 'pixel, needs you'}))
      .toBeVisible();
    await expect
      .element(rail().getByRole('link', {name: 'linkhq', exact: true}))
      .toBeVisible();
  });

  it('lights Workflows on any of the workflows’ pages', async () => {
    await openRail({
      route: '/workflows/$workflowId',
      path: () => '/workflows/workflow-1',
    });

    expect(slots()).toEqual([
      'linkhq',
      'pixel',
      'Add project',
      'Workflows (open)',
      'Settings',
    ]);
  });

  it('lights Settings on the settings', async () => {
    await openRail({route: '/settings', path: () => '/settings'});

    expect(slots().slice(-2)).toEqual(['Workflows', 'Settings (open)']);
  });

  it('opens the Add project dialog', async () => {
    await openRail();

    await rail().getByRole('button', {name: 'Add project'}).click();

    expect(useDialogs.getState().addProject).toBe(true);
  });
});

describe('ProjectRail’s project menu', () => {
  const dialog = () => page.getByRole('alertdialog');
  /**
   * linkhq's two tasks, one of the first's agents working, and a chat that
   * waits on you.
   */
  async function busy(b: FakeBackend, ids: {linkhq: string}) {
    const task = await b.api.tasks.createTask({
      projectId: ids.linkhq,
      title: 'Google auth',
      type: 'feat',
    });
    await b.api.tasks.createTask({
      projectId: ids.linkhq,
      title: 'Short links',
      type: 'feat',
    });
    b.setStatus(b.addAgentSession(task.id).id, 'working');
    const chat = await b.api.sessions.createProjectSession({
      projectId: ids.linkhq,
    });
    b.setStatus(chat.id, 'waiting');
  }
  /** Remove project…, from a right-click on the project's badge. */
  async function removeFrom(name: string) {
    await rail()
      .getByRole('link', {name: new RegExp(`^${name}`)})
      .click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Remove project…'}).click();
  }

  it('opens from a right-click on any project’s badge, open or not', async () => {
    await openRail({open: 'linkhq'});

    await rail().getByRole('link', {name: 'pixel'}).click({button: 'right'});

    await expect.element(page.getByRole('menu')).toBeVisible();
    expect(
      page
        .getByRole('menuitem')
        .elements()
        .map(item => item.textContent),
    ).toEqual(['Edit project', 'Remove project…']);
  });

  it('asks before removing, saying what goes, what stays and who is stopped first', async () => {
    const {backend} = await openRail({seed: busy});

    await removeFrom('linkhq');

    await expect.element(dialog()).toHaveAccessibleName('Remove linkhq?');
    await expect
      .element(dialog())
      .toHaveTextContent(
        'Remove linkhq?tukod forgets linkhq: its 2 tasks go, with their worktrees and any changes still in them, and so do its chats, facts and labels.The repo stays as it is: W:\\work\\linkhq, its files, commits and branches.Its 2 working agents are stopped first.It can’t be undone.Keep itEscRemove projectEnter',
      );
    await dialog().getByRole('button', {name: 'Keep it'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(backend.projects).toHaveLength(2);
    expect(
      backend.calls.filter(c => c.path === 'projects.removeProject'),
    ).toEqual([]);
  });

  it('says nothing of agents while none works', async () => {
    await openRail();

    await removeFrom('pixel');

    // No line about agents stopped first.
    await expect
      .element(dialog())
      .toHaveTextContent(
        'Remove pixel?tukod forgets pixel: its chats, facts and labels go.The repo stays as it is: W:\\work\\pixel, its files, commits and branches.It can’t be undone.Keep itEscRemove projectEnter',
      );
  });

  it('removes the project you are in, and opens the one below at the page last open there', async () => {
    const {backend, history, ids} = await openRail({
      open: 'linkhq',
      path: ({linkhq}) => `/projects/${linkhq}/tasks`,
      seed: (_, {pixel}) =>
        usePlaces.getState().setLastPage(pixel, `/projects/${pixel}/facts`),
    });

    await removeFrom('linkhq');
    await dialog().getByRole('button', {name: 'Remove project'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${ids.pixel}/facts`);
    expect(
      backend.calls.filter(c => c.path === 'projects.removeProject'),
    ).toEqual([{path: 'projects.removeProject', input: {id: ids.linkhq}}]);
    await expect
      .element(rail().getByRole('link', {name: 'linkhq'}))
      .not.toBeInTheDocument();
    expect(usePlaces.getState().lastPages).toEqual({
      [ids.pixel]: `/projects/${ids.pixel}/facts`,
    });
  });

  it('opens the one above when the last on the rail goes, at its first page if none was open there', async () => {
    const {history, ids} = await openRail({
      open: 'pixel',
      path: ({pixel}) => `/projects/${pixel}/tasks`,
    });

    await removeFrom('pixel');
    await dialog().getByRole('button', {name: 'Remove project'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${ids.linkhq}/tasks`);
  });

  it('leaves you where you are when the project removed is another', async () => {
    const {backend, history, ids} = await openRail({
      open: 'linkhq',
      path: ({linkhq}) => `/projects/${linkhq}/tasks`,
    });

    await removeFrom('pixel');
    await dialog().getByRole('button', {name: 'Remove project'}).click();

    await expect
      .element(rail().getByRole('link', {name: 'pixel'}))
      .not.toBeInTheDocument();
    expect(backend.projects.map(p => p.id)).toEqual([ids.linkhq]);
    expect(history.location.pathname).toBe(`/projects/${ids.linkhq}/tasks`);
  });

  it('says why a project couldn’t be removed, and keeps it', async () => {
    const {backend} = await openRail();
    backend.api.projects.removeProject = async () => {
      throw new Error('The repo is busy.');
    };

    await removeFrom('pixel');
    await dialog().getByRole('button', {name: 'Remove project'}).click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('The repo is busy.');
    await expect
      .element(rail().getByRole('link', {name: 'pixel'}))
      .toBeVisible();
  });

  it('opens Edit project on the project’s Overview, its head’s editor asked for', async () => {
    const {history, ids} = await openRail({open: 'linkhq'});

    await rail().getByRole('link', {name: 'pixel'}).click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Edit project'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${ids.pixel}/overview`);
    expect(useProjectEditor.getState().projectId).toBe(ids.pixel);
    useProjectEditor.getState().done();
  });
});
