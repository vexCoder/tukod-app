import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useChatDock} from '@/stores/chat-dock';
import {ChatDock} from './ChatDock';

const composer = () => page.getByRole('textbox', {name: 'Message'});
const log = (name: string) => page.getByRole('log', {name});
/** What the composer says about where you are, like `on Tasks`. */
const where = () =>
  page.getByRole('button', {name: "Don't say where you are"}).element()
    .parentElement?.textContent;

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

/** Two chats in linkhq. */
async function twoChats(b: FakeBackend, projectId: string) {
  await b.api.sessions.createProjectSession({projectId});
  await b.api.sessions.createProjectSession({projectId});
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

    await expect.element(log('Chat 1')).toBeVisible();
    expect(backend.sessions).toMatchObject([{projectId, workItemId: null}]);
    expect(
      backend.calls.filter(c => c.path === 'sessions.getProjectSession'),
    ).toEqual([{path: 'sessions.getProjectSession', input: {projectId}}]);
  });

  it('shows the chat picked for the project, or else its newest', async () => {
    const {backend, projectId} = await mountDock(twoChats);

    await expect.element(log('Chat 2')).toBeVisible();
    useChatDock.getState().show(projectId, backend.sessions[0]!.id);

    await expect.element(log('Chat 1')).toBeVisible();
  });

  it('keeps what you typed in each chat apart', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    const [first, second] = backend.sessions;

    await composer().fill('For the second');
    useChatDock.getState().show(projectId, first!.id);
    await expect.element(log('Chat 1')).toBeVisible();
    await expect.element(composer()).toHaveValue('');
    useChatDock.getState().show(projectId, second!.id);

    await expect.element(composer()).toHaveValue('For the second');
  });

  it('sends what you type with where you are, queued behind a turn', async () => {
    const {backend} = await mountDock(twoChats);

    expect(where()).toBe('on Tasks');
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
      page.getByRole('button', {name: "Don't say where you are"}).elements(),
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

    await expect.poll(where).toBe('on rule.never-call-xero · Tasks');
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
    await expect.poll(where).toBe('on Tasks');
  });

  it('asks about the fact on the overview from a page the agent isn’t told of', async () => {
    const {backend, projectId} = await mountDock(twoChats, {onPage: false});
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');

    await expect.poll(where).toBe('on rule.never-call-xero · Overview');
    await say('Why?');

    await expect
      .poll(() => sent(backend).map(input => (input as {view?: string}).view))
      .toEqual(["the fact rule.never-call-xero on the project's overview"]);
  });

  it('asks about the fact even once you stopped saying where you are', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    await page.getByRole('button', {name: "Don't say where you are"}).click();
    expect(
      page.getByRole('button', {name: "Don't say where you are"}).elements(),
    ).toEqual([]);

    useChatDock.getState().ask(projectId, 'rule.never-call-xero');
    await expect.poll(where).toBe('on rule.never-call-xero · Tasks');
    await say('Why?');

    await expect
      .poll(() => sent(backend).map(input => (input as {view?: string}).view))
      .toEqual([
        "the fact rule.never-call-xero on the list of the project's tasks",
      ]);
  });

  it('drops the fact, not where you are, with the where-tag’s ×', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');
    await expect.poll(where).toBe('on rule.never-call-xero · Tasks');

    await page.getByRole('button', {name: "Don't say where you are"}).click();

    await expect.poll(where).toBe('on Tasks');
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

  it('makes a new chat and shows it, or says why it can’t', async () => {
    const {backend, projectId} = await mountDock(twoChats);

    await page.getByRole('button', {name: 'New chat'}).click();
    await expect.element(log('Chat 3')).toBeVisible();
    expect(useChatDock.getState().chats[projectId]).toBe(
      backend.sessions[2]!.id,
    );

    backend.projects.splice(0);
    await page.getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.element(log('Chat 3')).toBeVisible();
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
