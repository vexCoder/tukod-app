import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useDialogs} from '@/stores/dialogs';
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
  seed?: (b: FakeBackend, ids: {linkhq: string; pixel: string}) => void;
} = {}) {
  let ids = {linkhq: '', pixel: ''};
  const mounted = await renderComponent(b => {
    ids = {
      linkhq: withProject(b, 'linkhq').projectId,
      pixel: withProject(b, 'pixel').projectId,
    };
    seed?.(b, ids);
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
