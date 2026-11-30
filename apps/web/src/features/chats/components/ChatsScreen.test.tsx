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

/**
 * Two chats, named by their first messages, Deploy plan and Review notes,
 * unless `untitled`; the second works with two prompts queued.
 */
async function twoChats(
  b: FakeBackend,
  projectId: string,
  {untitled = false}: {untitled?: boolean} = {},
) {
  const first = await b.api.sessions.createProjectSession({projectId});
  const second = await b.api.sessions.createProjectSession({projectId});
  if (!untitled) {
    await b.api.sessions.sendMessage({
      sessionId: first.id,
      text: 'Deploy plan',
    });
    await b.api.sessions.sendMessage({
      sessionId: second.id,
      text: 'Review notes',
    });
  }
  b.setStatus(second.id, 'working', ['Then update the docs', 'And the README']);
  return {first, second};
}

/** A chat's row, by its name. */
const row = (name: string) =>
  page.getByText(name, {exact: true}).element().parentElement!.parentElement!;

const created = (backend: FakeBackend) =>
  backend.calls.filter(c => c.path === 'sessions.createProjectSession');

describe('ChatsScreen', () => {
  it('shows the way to a first chat while the project has none, and makes it', async () => {
    const {backend, projectId} = await mountChats();

    await expect
      .element(page.getByRole('heading', {name: 'No chats yet'}))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    // The empty state's own: the window bar has none.
    await page.getByRole('button', {name: 'New chat'}).click();

    await expect.poll(() => created(backend)).toHaveLength(1);
    const [made] = backend.sessions;
    await expect
      .poll(() => useChatDock.getState())
      .toMatchObject({open: true, chats: {[projectId]: made!.id}});
  });

  it('has no New chat on its window bar: a chat comes from the chat button and its own +', async () => {
    await mountChats(twoChats);

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Chats'}))
      .toBeVisible();
    await expect
      .element(bar().getByRole('button', {name: 'New chat'}))
      .not.toBeInTheDocument();
  });

  it('says why a chat can’t be made', async () => {
    const {backend, projectId} = await mountChats();
    backend.projects.splice(0);

    await page.getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    expect(useChatDock.getState().open).toBe(false);
  });

  it('calls a chat nothing was said in New chat, muted, and counts what it has queued', async () => {
    await mountChats((b, projectId) =>
      twoChats(b, projectId, {untitled: true}),
    );
    const rows = () =>
      page
        .getByText('New chat', {exact: true})
        .elements()
        .map(name => name.parentElement!.parentElement!.textContent);

    await expect
      .poll(() => rows().sort())
      .toEqual(['New chat2 queued—now', 'New chat—now']);
    const name = page.getByText('New chat', {exact: true}).elements()[0]!;
    expect(getComputedStyle(name).color).toBe('rgb(138, 139, 145)');
  });

  it('names a chat by its first message, with no number', async () => {
    await mountChats(twoChats);

    await expect
      .poll(() => row('Review notes').textContent)
      .toMatch(/^Review notes/);
    expect(row('Deploy plan').textContent).not.toContain('Chat 1');
  });

  it('deletes a chat from its row’s menu, after asking', async () => {
    const {backend} = await mountChats(twoChats);
    await expect.element(page.getByText('Deploy plan')).toBeVisible();

    await page.getByText('Deploy plan').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Delete chat…'}).click();
    await page
      .getByRole('alertdialog', {name: 'Delete this chat?'})
      .getByRole('button', {name: 'Delete chat'})
      .click();

    await expect.element(page.getByText('Deploy plan')).not.toBeInTheDocument();
    expect(backend.sessions).toHaveLength(1);
    await expect.element(page.getByText('Review notes')).toBeVisible();
  });

  it('marks the chat the dock shows only while the dock is open: the one picked, or else the newest', async () => {
    const {backend, projectId} = await mountChats(twoChats);
    const opens = (name: string) =>
      page.getByRole('button', {name, exact: true});

    await expect
      .element(opens('Deploy plan'))
      .not.toHaveAttribute('aria-current');
    await expect
      .element(opens('Review notes'))
      .not.toHaveAttribute('aria-current');
    useChatDock.getState().setOpen(true);
    await expect
      .element(opens('Review notes'))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(opens('Deploy plan'))
      .not.toHaveAttribute('aria-current');

    await opens('Deploy plan').click();

    await expect
      .element(opens('Deploy plan'))
      .toHaveAttribute('aria-current', 'page');
    await expect
      .element(opens('Review notes'))
      .not.toHaveAttribute('aria-current');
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
      row('Deploy plan').querySelector<HTMLElement>(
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
