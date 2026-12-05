import {afterEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {cleanup} from 'vitest-browser-react';
import {addItem, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// Each app goes before the next test resets the stores: one still shown
// would see its dock close, and mark the next test's same-named chat seen.
afterEach(async () => {
  await cleanup();
});

const WORKING = 'rgb(228, 182, 75)';
const NEEDS_YOU = 'rgb(229, 115, 79)';
const PRIMARY = 'rgb(230, 230, 232)';

const sessions = () => page.getByRole('button', {name: /^Sessions/});
const list = () => page.getByRole('dialog', {name: 'Running sessions'});
const badge = () =>
  sessions().element().querySelector<HTMLElement>('[data-slot="badge"]');
const rows = () =>
  list()
    .getByRole('listitem')
    .elements()
    .map(row => row.textContent);
const dock = () => page.getByRole('complementary', {name: 'Chat'});
const chatToggle = () => page.getByRole('button', {name: 'Chat', exact: true});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

interface World {
  /** tukod, with TUK-1 and its W1 in In progress. */
  tukod: string;
  taskId: string;
  /** Build's session on W1. */
  build: string;
  /** linkhq, with two chats: Plan the deploy, then an untitled one. */
  linkhq: string;
  deploy: string;
  untitled: string;
}

/**
 * tukod's TUK-1 with Build on W1, and linkhq's two chats, nothing running
 * yet; the app opens on tukod's tasks.
 */
async function openWorld(more?: (b: FakeBackend, world: World) => void) {
  let world!: World;
  const app = await renderAppAfter(async b => {
    const seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {column: 'doing'});
    const build = b.addWorkItemSession(seeded.taskId, 1).id;
    const {projectId: linkhq} = withProject(b, 'linkhq');
    const deploy = (
      await b.api.sessions.createProjectSession({projectId: linkhq})
    ).id;
    b.agentDoes(deploy, {
      type: 'event',
      event: 'prompt',
      data: {text: 'Plan the deploy'},
    });
    const untitled = (
      await b.api.sessions.createProjectSession({projectId: linkhq})
    ).id;
    world = {
      tukod: seeded.projectId,
      taskId: seeded.taskId,
      build,
      linkhq,
      deploy,
      untitled,
    };
    more?.(b, world);
    return `/projects/${seeded.projectId}/tasks`;
  });
  await expect.element(sessions()).toBeVisible();
  return {...app, ...world};
}

/** The names of the window bar's cells at its end, in order. */
function barCells(): string[] {
  const bar = page
    .getByRole('button', {name: 'Minimise'})
    .element()
    .closest('header')!;
  return [...bar.querySelectorAll('button')]
    .map(b => b.getAttribute('aria-label') ?? '')
    .filter(label => label !== '')
    .slice(-5);
}

describe('the sessions button', () => {
  it('sits left of the Chat toggle, with no badge while nothing runs', async () => {
    await openWorld();

    expect(barCells()).toEqual([
      'Sessions',
      'Chat',
      'Minimise',
      'Maximise',
      'Close',
    ]);
    expect(badge()).toBeNull();
  });

  it('sits just left of Minimise where there is no chat', async () => {
    // Settings has no chat.
    await renderApp('/settings');

    await expect.element(sessions()).toBeVisible();
    expect(barCells().slice(-4)).toEqual([
      'Sessions',
      'Minimise',
      'Maximise',
      'Close',
    ]);
  });

  it('counts every project’s running sessions, amber while they only work, orange once one waits on you', async () => {
    const {backend, build, deploy} = await openWorld();

    backend.setStatus(build, 'working');
    await expect
      .element(sessions())
      .toHaveAccessibleName('Sessions, 1 running');
    expect(badge()!.textContent).toBe('1');
    expect(getComputedStyle(badge()!).backgroundColor).toBe(WORKING);

    backend.setStatus(deploy, 'waiting');
    await expect
      .element(sessions())
      .toHaveAccessibleName('Sessions, 2 running, 1 waiting on you');
    expect(badge()!.textContent).toBe('2');
    expect(getComputedStyle(badge()!).backgroundColor).toBe(NEEDS_YOU);

    backend.setStatus(deploy, 'idle');
    backend.setStatus(build, 'idle');
    await expect.element(sessions()).toHaveAccessibleName('Sessions');
    expect(badge()).toBeNull();
  });
});

describe('the sessions list', () => {
  it('lists them newest first, each keeping its place as it starts waiting on you', async () => {
    const {backend, build} = await openWorld((b, w) => {
      b.setStatus(w.build, 'working');
      b.setStatus(w.deploy, 'working');
    });

    await sessions().click();

    await expect
      .poll(rows)
      .toEqual(['LINlinkhq · Chatworking', 'TUKTUK-1 · Build · W1working']);
    backend.setStatus(build, 'waiting');
    await expect
      .poll(rows)
      .toEqual([
        'LINlinkhq · Chatworking',
        'TUKTUK-1 · Build · W1waiting on you',
      ]);
    await expect
      .element(list().getByRole('button', {name: /^Stop all/}))
      .toHaveTextContent("Stop all2 sessions, and what's queued");
  });

  it('stops one session from its row, which leaves the list', async () => {
    const {backend, build, deploy} = await openWorld((b, w) => {
      b.setStatus(w.build, 'working');
      b.setStatus(w.deploy, 'waiting');
    });

    await sessions().click();
    await list().getByRole('button', {name: 'Stop TUK-1 · Build · W1'}).click();

    await expect.poll(rows).toEqual(['LINlinkhq · Chatwaiting on you']);
    expect(callsTo(backend, 'sessions.stopSession')).toEqual([
      {sessionId: build},
    ]);
    await expect
      .element(sessions())
      .toHaveAccessibleName('Sessions, 1 running, 1 waiting on you');
    expect(callsTo(backend, 'sessions.stopSession')).not.toContainEqual({
      sessionId: deploy,
    });
  });

  it('stops every session from Stop all, with no confirm, then says nothing runs', async () => {
    const {backend} = await openWorld((b, w) => {
      b.setStatus(w.build, 'working');
      b.setStatus(w.deploy, 'waiting');
    });

    await sessions().click();
    await list()
      .getByRole('button', {name: /^Stop all/})
      .click();

    await expect.element(list().getByText('Nothing running')).toBeVisible();
    expect(callsTo(backend, 'sessions.stopAllSessions')).toEqual([undefined]);
    expect(
      list()
        .getByRole('button', {name: /^Stop all/})
        .elements(),
    ).toEqual([]);
    await expect.element(sessions()).toHaveAccessibleName('Sessions');
    expect(badge()).toBeNull();
  });

  it('opens a work item’s agent on that work item’s page, and closes', async () => {
    const {history, tukod, taskId} = await openWorld((b, w) => {
      b.setStatus(w.build, 'working');
    });

    await sessions().click();
    await list()
      .getByRole('button', {name: 'TUK-1 · Build · W1, working'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${tukod}/tasks/${taskId}/items/1`);
    await expect.element(list()).not.toBeInTheDocument();
    await expect
      .element(
        page.getByRole('heading', {level: 1, name: 'Google OAuth client'}),
      )
      .toBeVisible();
  });

  it('opens a chat in its project with the dock open on it', async () => {
    const {history, linkhq} = await openWorld((b, w) => {
      b.setStatus(w.deploy, 'waiting');
    });

    await sessions().click();
    await list()
      .getByRole('button', {name: 'linkhq · Chat, waiting on you'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${linkhq}/tasks`);
    await expect.element(list()).not.toBeInTheDocument();
    await expect.element(dock()).toBeVisible();
    // The chat that waits, not the project's newest.
    await expect
      .element(dock().getByRole('button', {name: 'Chat: Plan the deploy'}))
      .toBeVisible();
  });

  it('closes on Esc, a click outside, or the button again', async () => {
    await openWorld();

    await sessions().click();
    await expect.element(list().getByText('Nothing running')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(list()).not.toBeInTheDocument();

    await sessions().click();
    await expect.element(list()).toBeVisible();
    await page.getByRole('main').click({position: {x: 10, y: 200}});
    await expect.element(list()).not.toBeInTheDocument();

    await sessions().click();
    await expect.element(list()).toBeVisible();
    await sessions().click();
    await expect.element(list()).not.toBeInTheDocument();
  });
});

describe('the Chat toggle’s dot', () => {
  const dot = () =>
    page.getByRole('img', {name: /^(New reply|Waiting on you)$/});

  /** tukod with one chat, the dock closed. */
  async function openTukod() {
    let chatId = '';
    let otherChat = '';
    const app = await renderAppAfter(async b => {
      const {projectId} = withProject(b, 'tukod');
      chatId = (await b.api.sessions.createProjectSession({projectId})).id;
      b.agentDoes(chatId, {type: 'message', text: 'An old answer.'});
      const {projectId: other} = withProject(b, 'linkhq');
      otherChat = (
        await b.api.sessions.createProjectSession({projectId: other})
      ).id;
      return `/projects/${projectId}/tasks`;
    });
    await expect.element(chatToggle()).toBeVisible();
    return {...app, chatId, otherChat};
  }

  it('shows nothing for what the chat said before you saw it', async () => {
    const {backend, chatId} = await openTukod();
    // Once the chat's stream has told what it said, a wait shows, then goes.
    backend.setStatus(chatId, 'waiting');
    await expect.element(dot()).toHaveAccessibleName('Waiting on you');

    backend.setStatus(chatId, 'idle');

    await expect.element(dot()).not.toBeInTheDocument();
  });

  it('shows a new reply’s dot while the dock is closed, cleared when the chat opens', async () => {
    const {backend, chatId} = await openTukod();

    backend.agentDoes(chatId, {
      type: 'message',
      text: 'Done: the deploy runs.',
    });

    await expect.element(dot()).toHaveAccessibleName('New reply');
    expect(getComputedStyle(dot().element()).backgroundColor).toBe(PRIMARY);
    await chatToggle().click();
    await expect.element(dock()).toBeVisible();
    await expect.element(dot()).not.toBeInTheDocument();
    await chatToggle().click();
    await expect.element(dock()).not.toBeInTheDocument();
    expect(dot().elements()).toEqual([]);
  });

  it('turns orange while the chat waits on you', async () => {
    const {backend, chatId} = await openTukod();

    backend.setStatus(chatId, 'waiting');

    await expect.element(dot()).toHaveAccessibleName('Waiting on you');
    expect(getComputedStyle(dot().element()).backgroundColor).toBe(NEEDS_YOU);
    await chatToggle().click();
    await expect.element(dot()).not.toBeInTheDocument();
  });

  it('shows nothing for another project’s chat: that one is in the sessions list', async () => {
    const {backend, otherChat} = await openTukod();

    backend.agentDoes(otherChat, {type: 'message', text: 'Elsewhere.'});
    backend.setStatus(otherChat, 'waiting');

    await expect
      .element(sessions())
      .toHaveAccessibleName('Sessions, 1 running, 1 waiting on you');
    expect(dot().elements()).toEqual([]);
  });
});
