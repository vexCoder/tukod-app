import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useChatDock} from '@/stores/chat-dock';
import {ChatDock} from './ChatDock';

const composer = () => page.getByRole('textbox', {name: 'Message'});
const log = (name: string) => page.getByRole('log', {name});
/** The fact the composer is about to ask about, as its tag says it; the page never shows. */
const where = () =>
  page.getByRole('button', {name: "Don't ask about it"}).elements()[0]
    ?.parentElement?.textContent ?? null;

/** The dock alone for linkhq, on its Tasks list unless `onPage` is false. */
async function mountDock(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown> | void,
  {onPage = true}: {onPage?: boolean} = {},
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return onPage
      ? {
          ui: <ChatDock projectId={projectId} />,
          route: '/projects/$projectId/tasks',
          path: `/projects/${projectId}/tasks`,
        }
      : {ui: <ChatDock projectId={projectId} />};
  });
  await expect.element(composer()).toBeVisible();
  return {...mounted, projectId};
}

/** Two chats in linkhq, named by their first messages: Deploy plan, then Review notes. */
async function twoChats(b: FakeBackend, projectId: string) {
  for (const text of ['Deploy plan', 'Review notes']) {
    const chat = await b.api.sessions.createProjectSession({projectId});
    await b.api.sessions.sendMessage({sessionId: chat.id, text});
  }
}

const sent = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'sessions.sendMessage')
    .map(c => c.input);

/** Types `text` and sends it with Enter. */
async function say(text: string) {
  await composer().fill(text);
  await userEvent.keyboard('{Enter}');
}

describe('ChatDock', () => {
  it('makes the project’s first chat while it has none', async () => {
    const {backend, projectId} = await mountDock();

    await expect.element(log('New chat')).toBeVisible();
    expect(backend.sessions).toMatchObject([{projectId, workItemId: null}]);
    expect(
      backend.calls.filter(c => c.path === 'sessions.getProjectSession'),
    ).toEqual([{path: 'sessions.getProjectSession', input: {projectId}}]);
  });

  it('shows the chat picked for the project, or else its newest', async () => {
    const {backend, projectId} = await mountDock(twoChats);

    await expect.element(log('Review notes')).toBeVisible();
    useChatDock.getState().show(projectId, backend.sessions[0]!.id);

    await expect.element(log('Deploy plan')).toBeVisible();
  });

  it('keeps what you typed in each chat apart', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    const [first, second] = backend.sessions;

    await composer().fill('For the second');
    useChatDock.getState().show(projectId, first!.id);
    await expect.element(log('Deploy plan')).toBeVisible();
    await expect.element(composer()).toHaveValue('');
    useChatDock.getState().show(projectId, second!.id);

    await expect.element(composer()).toHaveValue('For the second');
  });

  it('sends what you type with where you are, unseen, queued behind a turn', async () => {
    const {backend} = await mountDock(twoChats);

    // The page goes to the agent, but nothing in the composer says so.
    expect(where()).toBeNull();
    await say('  How does the board pick a session? ');

    await expect.element(composer()).toHaveValue('');
    await expect
      .poll(() => sent(backend))
      .toEqual([
        {
          sessionId: backend.sessions[1]!.id,
          text: 'How does the board pick a session?',
          whenBusy: 'queue',
          view: "the list of the project's tasks",
        },
      ]);
  });

  it('says nothing of where you are on a page the agent isn’t told of', async () => {
    const {backend} = await mountDock(twoChats, {onPage: false});

    expect(
      page.getByRole('button', {name: "Don't ask about it"}).elements(),
    ).toEqual([]);
    await say('Hello');

    await expect.poll(() => sent(backend)).toHaveLength(1);
    expect(sent(backend)[0]).not.toHaveProperty('view');
  });

  it('sends one now with Ctrl+Enter while the agent works, interrupting it', async () => {
    const {backend} = await mountDock(twoChats);
    const chat = backend.sessions[1]!.id;
    backend.agentHolds(chat);
    await say('First');
    await expect.element(page.getByText('working')).toBeVisible();

    await composer().fill('Stop, do this instead');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await expect
      .poll(() =>
        sent(backend).map(input => (input as {whenBusy: string}).whenBusy),
      )
      .toEqual(['queue', 'interrupt']);
  });

  it('asks about the fact Ask the chat dropped in, says so, then asks about nothing', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');

    await expect.poll(where).toBe('rule.never-call-xero');
    await say('Why is this a rule?');

    await expect
      .poll(() => sent(backend))
      .toEqual([
        {
          sessionId: backend.sessions[1]!.id,
          text: 'Why is this a rule?',
          whenBusy: 'queue',
          view: "the fact rule.never-call-xero on the list of the project's tasks",
        },
      ]);
    expect(useChatDock.getState().asking).toEqual({});
    await expect.poll(where).toBeNull();
  });

  it('asks about the fact on the overview from a page the agent isn’t told of', async () => {
    const {backend, projectId} = await mountDock(twoChats, {onPage: false});
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');

    await expect.poll(where).toBe('rule.never-call-xero');
    await say('Why?');

    await expect
      .poll(() => sent(backend).map(input => (input as {view?: string}).view))
      .toEqual(["the fact rule.never-call-xero on the project's overview"]);
  });

  it('drops the fact, not where you are, with the where-tag’s ×', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');
    await expect.poll(where).toBe('rule.never-call-xero');

    await page.getByRole('button', {name: "Don't ask about it"}).click();

    await expect.poll(where).toBeNull();
    expect(useChatDock.getState().asking).toEqual({});
    await say('Hello');
    await expect
      .poll(() => sent(backend).map(input => (input as {view?: string}).view))
      .toEqual(["the list of the project's tasks"]);
  });

  it('says why a message wasn’t sent, until the next one is', async () => {
    const {backend} = await mountDock(twoChats);
    const chat = backend.sessions.splice(1, 1)[0]!;

    await say('Hello');
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no session "${chat.id}".`);

    backend.sessions.push(chat);
    await say('Hello again');

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    await expect.element(page.getByText('Hello again')).toBeVisible();
  });

  it('makes a new chat and shows it, then opens that one while it is still empty', async () => {
    const {backend, projectId} = await mountDock(twoChats);

    await page.getByRole('button', {name: 'New chat'}).click();
    await expect.element(log('New chat')).toBeVisible();
    expect(backend.sessions).toHaveLength(3);
    expect(useChatDock.getState().chats[projectId]).toBe(
      backend.sessions[2]!.id,
    );
    useChatDock.getState().show(projectId, backend.sessions[0]!.id);
    await expect.element(log('Deploy plan')).toBeVisible();

    await page.getByRole('button', {name: 'New chat'}).click();

    await expect.element(log('New chat')).toBeVisible();
    expect(backend.sessions).toHaveLength(3);
    expect(
      backend.calls.filter(c => c.path === 'sessions.createProjectSession'),
    ).toHaveLength(1);
  });

  it('says why a new chat can’t be made', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    backend.projects.splice(0);

    await page.getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.element(log('Review notes')).toBeVisible();
  });

  it('shows what you send at once, before the agent’s log has it, and once only after', async () => {
    const {backend} = await mountDock(twoChats);
    const {sendMessage} = backend.api.sessions;
    let release = () => {};
    // The message reaches the log only once let go, as a starting agent's does.
    backend.api.sessions.sendMessage = async input => {
      await new Promise<void>(resolve => {
        release = resolve;
      });
      return sendMessage(input);
    };

    await say('Ship it');

    const chat = log('Review notes');
    await expect.element(chat.getByText('Ship it')).toBeVisible();
    release();
    await expect.poll(() => sent(backend)).toHaveLength(1);
    await expect
      .poll(() => chat.getByText('Ship it', {exact: true}).elements().length)
      .toBe(1);
  });

  it('deletes the chat shown from its menu, and moves on to the next', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    useChatDock.getState().show(projectId, backend.sessions[0]!.id);
    await expect.element(log('Deploy plan')).toBeVisible();

    await page.getByRole('button', {name: 'Chat actions'}).click();
    await page.getByRole('menuitem', {name: 'Delete chat…'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Delete this chat?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete this chat?“Deploy plan” goes, with all its messages: what you asked, Claude Code’s replies and the tools it ran. What it changed stays: files in the repo, its commits and branches, and the facts and tags it wrote.It can’t be undone.Keep itEscDelete chatEnter',
      );
    await dialog.getByRole('button', {name: 'Delete chat'}).click();

    await expect.element(log('Review notes')).toBeVisible();
    expect(backend.sessions.map(c => c.id)).toHaveLength(1);
    expect(
      backend.calls.filter(c => c.path === 'sessions.removeSession'),
    ).toHaveLength(1);
  });

  it('tells the agent your answer to what it asks leave for', async () => {
    const {backend} = await mountDock(twoChats);
    const chat = backend.sessions[1]!.id;
    backend.agentWill(chat, {
      type: 'permission',
      toolCallId: 't9',
      title: 'pnpm db:migrate',
    });
    await say('Migrate');

    await page.getByRole('button', {name: 'Reject'}).click();

    await expect.element(page.getByText('Rejected')).toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'sessions.answerPermission'),
    ).toEqual([
      {
        path: 'sessions.answerPermission',
        input: {sessionId: chat, toolCallId: 't9', decision: 'reject'},
      },
    ]);
  });
});
