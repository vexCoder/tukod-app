import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useChatDock} from '@/stores/chat-dock';
import {ChatsScreen} from './ChatsScreen';

// Wide enough for a row's words, line and meta.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const bar = () => page.getByRole('banner', {name: 'Window bar'});

/** The Chats list alone, for linkhq as `seed` leaves it. */
async function mountChats(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return {
      ui: <ChatsScreen projectId={projectId} />,
      route: '/projects/$projectId/chats',
      path: `/projects/${projectId}/chats`,
    };
  });
  await expect
    .element(bar().getByRole('heading', {level: 1, name: 'Chats'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** Two chats nothing was said in yet; the second works with two prompts queued. */
async function twoChats(b: FakeBackend, projectId: string) {
  const first = await b.api.sessions.createProjectSession({projectId});
  const second = await b.api.sessions.createProjectSession({projectId});
  b.setStatus(second.id, 'working', ['Then update the docs', 'And the README']);
  return {first, second};
}

/** A chat's row, by its number. */
const row = (number: number) =>
  page.getByText(`Chat ${number}`, {exact: true}).element().parentElement!;

const created = (backend: FakeBackend) =>
  backend.calls.filter(c => c.path === 'sessions.createProjectSession');

describe('ChatsScreen', () => {
  it('shows the way to a first chat while the project has none, and makes it', async () => {
    const {backend, projectId} = await mountChats();

    await expect
      .element(page.getByRole('heading', {name: 'No chats yet'}))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    // The empty state's own, after the window bar's.
    await page.getByRole('button', {name: 'New chat'}).last().click();

    await expect.poll(() => created(backend)).toHaveLength(1);
    const [made] = backend.sessions;
    await expect
      .poll(() => useChatDock.getState())
      .toMatchObject({open: true, chats: {[projectId]: made!.id}});
  });

  it('makes a new chat from the window bar and shows it in the dock', async () => {
    const {backend, projectId} = await mountChats(twoChats);

    await bar().getByRole('button', {name: 'New chat'}).click();

    await expect.poll(() => backend.sessions).toHaveLength(3);
    expect(created(backend)).toEqual([
      {path: 'sessions.createProjectSession', input: {projectId}},
    ]);
    await expect
      .poll(() => useChatDock.getState().chats[projectId])
      .toBe(backend.sessions[2]!.id);
  });

  it('says why a chat can’t be made', async () => {
    const {backend, projectId} = await mountChats(twoChats);
    backend.projects.splice(0);

    await bar().getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    expect(useChatDock.getState().open).toBe(false);
  });

  it('calls a chat nothing was said in New chat, and counts what it has queued', async () => {
    await mountChats(twoChats);

    await expect
      .poll(() => row(2).textContent)
      .toBe('Chat 2New chat2 queued—now');
    expect(row(1).textContent).toBe('Chat 1New chat—now');
  });

  it('marks the chat the dock shows only while the dock is open: the one picked, or else the newest', async () => {
    const {backend, projectId} = await mountChats(twoChats);
    const opens = (number: number) =>
      page.elementLocator(row(number)).getByRole('button');

    await expect.element(opens(1)).not.toHaveAttribute('aria-current');
    await expect.element(opens(2)).not.toHaveAttribute('aria-current');
    useChatDock.getState().setOpen(true);
    await expect.element(opens(2)).toHaveAttribute('aria-current', 'page');
    await expect.element(opens(1)).not.toHaveAttribute('aria-current');

    await opens(1).click();

    await expect.element(opens(1)).toHaveAttribute('aria-current', 'page');
    await expect.element(opens(2)).not.toHaveAttribute('aria-current');
    expect(useChatDock.getState().chats[projectId]).toBe(
      backend.sessions[0]!.id,
    );
  });

  it('shows each chat’s context share as its agent reports it, in its column before the time', async () => {
    let chatId = '';
    const {backend} = await mountChats(async (b, projectId) => {
      chatId = (await twoChats(b, projectId)).first.id;
    });
    const meter = () =>
      row(1).querySelector<HTMLElement>(
        '[role="meter"][aria-label="Context"]',
      )!;
    await expect
      .poll(() => meter().getAttribute('aria-valuetext'))
      .toBe('Not known yet');

    backend.agentDoes(chatId, {
      type: 'event',
      event: 'usage',
      data: {sessionUpdate: 'usage_update', used: 538_400, size: 1_000_000},
    });

    await expect
      .poll(() => meter().getAttribute('aria-valuetext'))
      .toBe('54% used');
    const column = meter().getBoundingClientRect();
    const time = meter().nextElementSibling!.getBoundingClientRect();
    expect(column.width).toBe(64);
    expect(time.left - column.right).toBe(12);
  });
});
