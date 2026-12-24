import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useChatDock} from '@/stores/chat-dock';
import {ChatDock} from './ChatDock';

const composer = () => page.getByRole('textbox', {name: 'Message'});
const log = (name: string) => page.getByRole('log', {name});
/** The fact the composer is about to ask about, as its label says it; the page never shows. */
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

/**
 * Three chats in linkhq, made in this order: Deploy plan, Review notes, Fix
 * the script. Deploy plan says something again last.
 */
async function threeChats(b: FakeBackend, projectId: string) {
  const made = [];
  for (const text of ['Deploy plan', 'Review notes', 'Fix the script']) {
    const chat = await b.api.sessions.createProjectSession({projectId});
    await b.api.sessions.sendMessage({sessionId: chat.id, text});
    made.push(chat);
    await new Promise(resolve => setTimeout(resolve, 5));
  }
  await b.api.sessions.sendMessage({
    sessionId: made[0]!.id,
    text: 'And the rollback',
  });
}

/** The switcher's rows, top to bottom, by name. */
const switcherRows = () =>
  page
    .getByRole('dialog', {name: 'Chats'})
    .getByRole('option')
    .elements()
    .map(o => o.getAttribute('aria-label') ?? o.textContent);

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
    expect(backend.sessions).toMatchObject([{projectId}]);
    expect(
      backend.calls.filter(c => c.path === 'sessions.getProjectSession'),
    ).toEqual([{path: 'sessions.getProjectSession', input: {projectId}}]);
  });

  it('says where the chat runs: its project and the project’s folder', async () => {
    await mountDock();

    await expect
      .element(page.getByRole('note', {name: 'Where this chat runs'}))
      .toHaveTextContent('linkhq·W:\\work\\linkhq');
  });

  it('keeps chats with no project apart from the projects’, saying no folder', async () => {
    const {backend} = await renderComponent(async b => {
      withProject(b);
      return {ui: <ChatDock projectId={null} />};
    });
    await expect.element(composer()).toBeVisible();

    expect(
      page.getByRole('note', {name: 'Where this chat runs'}).elements(),
    ).toEqual([]);
    // An empty chat is opened again rather than another made.
    await say('Shape a workflow');
    await expect.element(log('Shape a workflow')).toBeVisible();
    await page.getByRole('button', {name: 'New chat'}).click();

    await expect.poll(() => backend.sessions.length).toBe(2);
    expect(backend.sessions).toMatchObject([
      {projectId: null},
      {projectId: null},
    ]);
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
          id: expect.any(String),
          text: 'How does the board pick a session?',
          whenBusy: 'queue',
          view: "the project's board",
        },
      ]);
  });

  it('sends pictures pasted in with a message, and shows them', async () => {
    const {backend} = await mountDock(twoChats);
    const dot =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=';
    const shot = new File(
      [Uint8Array.from(atob(dot), c => c.charCodeAt(0))],
      'shot.png',
      {type: 'image/png'},
    );
    const clipboard = new DataTransfer();
    clipboard.items.add(shot);

    composer()
      .element()
      .dispatchEvent(
        new ClipboardEvent('paste', {
          clipboardData: clipboard,
          bubbles: true,
          cancelable: true,
        }),
      );
    await expect
      .element(page.getByRole('button', {name: 'Remove shot.png'}))
      .toBeVisible();
    await say('What is wrong here?');

    await expect
      .element(page.getByRole('button', {name: 'Remove shot.png'}))
      .not.toBeInTheDocument();
    await expect
      .poll(() => sent(backend))
      .toEqual([
        expect.objectContaining({
          text: 'What is wrong here?',
          images: [{mimeType: 'image/png', data: dot, name: 'shot.png'}],
        }),
      ]);
    await expect
      .element(log('Review notes').getByRole('img', {name: 'shot.png'}))
      .toBeVisible();
  });

  it('sends a file dropped in, even as it is still being copied, and shows it', async () => {
    const {backend} = await mountDock(twoChats);
    const dropped = new DataTransfer();
    dropped.items.add(new File(['id,name'], 'clients.csv'));

    composer()
      .element()
      .dispatchEvent(
        new DragEvent('drop', {
          dataTransfer: dropped,
          bubbles: true,
          cancelable: true,
        }),
      );
    await say('Check these');

    await expect.poll(() => sent(backend)).toHaveLength(1);
    expect(sent(backend)).toEqual([
      expect.objectContaining({
        text: 'Check these',
        files: [backend.sentFiles[0]!.path],
      }),
    ]);
    expect(backend.sentFiles.map(f => f.name)).toEqual(['clients.csv']);
    await expect
      .element(
        log('Review notes').getByRole('button', {
          name: 'Show clients.csv in its folder',
        }),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Remove clients.csv'}))
      .not.toBeInTheDocument();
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
          id: expect.any(String),
          text: 'Why is this a rule?',
          whenBusy: 'queue',
          view: "the fact rule.never-call-xero on the project's board",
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

  it('drops the fact, not where you are, with the fact chip’s ×', async () => {
    const {backend, projectId} = await mountDock(twoChats);
    useChatDock.getState().ask(projectId, 'rule.never-call-xero');
    await expect.poll(where).toBe('rule.never-call-xero');

    await page.getByRole('button', {name: "Don't ask about it"}).click();

    await expect.poll(where).toBeNull();
    expect(useChatDock.getState().asking).toEqual({});
    await say('Hello');
    await expect
      .poll(() => sent(backend).map(input => (input as {view?: string}).view))
      .toEqual(["the project's board"]);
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

  it('deletes the chat shown from its menu, and moves on to the next newest', async () => {
    const {backend, projectId} = await mountDock(threeChats);
    useChatDock.getState().show(projectId, backend.sessions[2]!.id);
    await expect.element(log('Fix the script')).toBeVisible();

    await page.getByRole('button', {name: 'Chat actions'}).click();
    await page.getByRole('menuitem', {name: 'Delete this chat…'}).click();
    const dialog = page.getByRole('alertdialog', {name: 'Delete this chat?'});
    await expect
      .element(dialog)
      .toHaveTextContent(
        'Delete this chat?“Fix the script” goes, with all its messages: what you asked, Claude Code’s replies and the tools it ran.What it changed stays: files in the repo, its commits and branches, and the facts and labels it wrote.It can’t be undone.Keep itEscDelete chatEnter',
      );
    await dialog.getByRole('button', {name: 'Delete chat'}).click();

    // Deploy plan said something last, after Fix the script.
    await expect.element(log('Deploy plan')).toBeVisible();
    expect(backend.sessions.map(c => c.id)).toHaveLength(2);
    expect(
      backend.calls.filter(c => c.path === 'sessions.removeSession'),
    ).toEqual([
      {path: 'sessions.removeSession', input: {sessionId: expect.any(String)}},
    ]);
  });

  it('closes once its last chat is deleted', async () => {
    const {backend} = await mountDock();
    useChatDock.getState().setOpen(true);

    await page.getByRole('button', {name: 'Chat actions'}).click();
    await page.getByRole('menuitem', {name: 'Delete this chat…'}).click();
    await page.getByRole('button', {name: 'Delete chat'}).click();

    await expect.poll(() => useChatDock.getState().open).toBe(false);
    expect(backend.sessions).toEqual([]);
  });

  it('lists the project’s chats in its switcher, the one that last did something first, with when', async () => {
    await mountDock(threeChats);

    await page.getByRole('button', {name: 'Chat: Fix the script'}).click();

    await expect
      .poll(switcherRows)
      .toEqual([
        'New chat',
        'Deploy plan, idle',
        'Fix the script, idle, shown',
        'Review notes, idle',
      ]);
    await expect
      .element(page.getByRole('option', {name: 'Deploy plan, idle'}))
      .toHaveTextContent('Deploy plannow');
  });

  it('switches to the chat picked in its switcher', async () => {
    const {projectId, backend} = await mountDock(threeChats);

    await page.getByRole('button', {name: 'Chat: Fix the script'}).click();
    await page.getByRole('option', {name: 'Review notes, idle'}).click();

    await expect.element(log('Review notes')).toBeVisible();
    expect(useChatDock.getState().chats[projectId]).toBe(
      backend.sessions[1]!.id,
    );
  });

  it('opens the empty new chat from its switcher’s New chat rather than make another', async () => {
    const {backend} = await mountDock(threeChats);

    await page.getByRole('button', {name: 'Chat: Fix the script'}).click();
    await page.getByRole('option', {name: 'New chat', exact: true}).click();
    await expect.element(log('New chat')).toBeVisible();
    await page.getByRole('button', {name: 'Chat: New chat'}).click();
    await page.getByRole('option', {name: 'New chat', exact: true}).click();

    await expect.element(log('New chat')).toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'sessions.createProjectSession'),
    ).toHaveLength(1);
  });

  it('deletes a chat from its row in the switcher, leaving the one shown', async () => {
    const {backend} = await mountDock(threeChats);
    const review = backend.sessions[1]!.id;

    await page.getByRole('button', {name: 'Chat: Fix the script'}).click();
    const row = page.getByRole('option', {name: 'Review notes, idle'});
    await row.hover();
    await row.getByRole('button', {name: 'Review notes’s actions'}).click();
    await page.getByRole('menuitem', {name: 'Delete chat…'}).click();
    await expect
      .element(page.getByRole('alertdialog', {name: 'Delete this chat?'}))
      .toHaveTextContent(
        'Delete this chat?“Review notes” goes, with all its messages: what you asked, Claude Code’s replies and the tools it ran.What it changed stays: files in the repo, its commits and branches, and the facts and labels it wrote.It can’t be undone.Keep itEscDelete chatEnter',
      );
    await page.getByRole('button', {name: 'Delete chat'}).click();

    await expect
      .poll(() => backend.sessions.map(c => c.id))
      .not.toContain(review);
    await expect.element(log('Fix the script')).toBeVisible();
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

    await expect.element(page.getByText('You said no')).toBeVisible();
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

describe('the questions a chat asked', () => {
  const card = () => page.getByRole('group', {name: 'Questions'});
  const form = (name: string) => card().getByRole('form', {name});
  const callsTo = (backend: FakeBackend, path: string) =>
    backend.calls.filter(c => c.path === path).map(c => c.input);
  let taskId = '';
  let chatId = '';
  /** What the chat was told, in its log. */
  const prompts = (backend: FakeBackend) =>
    backend.events.filter(e => e.sessionId === chatId && e.type === 'prompt');

  /** TUK-1 made in the chat, which then asked where, which scopes and what name. */
  async function asking(b: FakeBackend, projectId: string) {
    const chat = await b.api.sessions.createProjectSession({projectId});
    chatId = chat.id;
    await b.api.sessions.sendMessage({sessionId: chatId, text: 'Google auth'});
    const task = await b.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    taskId = task.id;
    b.agentAsks(chatId, taskId, {
      text: 'Where do tokens live?',
      options: [{label: 'The OS keychain'}, {label: 'A file'}],
    });
    b.agentAsks(chatId, taskId, {
      text: 'Which scopes?',
      options: [{label: 'openid'}, {label: 'plus calendar'}],
    });
    b.agentAsks(chatId, taskId, {text: 'What is it called?'});
  }

  it('come one by one over the message box, and are told together after the last', async () => {
    const {backend} = await mountDock(asking);

    await expect.element(card().getByText('1 of 3')).toBeVisible();
    await expect.element(card().getByText(/^For [A-Z]+-1$/)).toBeVisible();
    await expect
      .element(page.getByRole('button', {name: /Asked 3 questions/}))
      .toBeVisible();

    await form('Q1 Where do tokens live?')
      .getByRole('button', {name: 'The OS keychain'})
      .click();
    await expect.element(card().getByText('2 of 3')).toBeVisible();
    await expect.element(card().getByText(/ · 1 answered$/)).toBeVisible();
    await form('Q2 Which scopes?')
      .getByRole('button', {name: 'Skip for now'})
      .click();
    await expect.element(form('Q3 What is it called?')).toBeVisible();
    // Nothing is told while one waits.
    expect(prompts(backend)).toHaveLength(1);
    await form('Q3 What is it called?')
      .getByRole('textbox', {name: 'Your own words'})
      .fill('Sign out');
    await userEvent.keyboard('{Enter}');

    await expect.element(card()).not.toBeInTheDocument();
    await expect.element(page.getByText('Answered 2 questions')).toBeVisible();
    expect(
      page
        .getByRole('definition')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['The OS keychain', 'Skipped for now', 'Sign out']);
    expect(callsTo(backend, 'tasks.questions.answerQuestion')).toEqual([
      {taskId, number: 1, answer: {options: [0]}, together: true},
      {taskId, number: 3, answer: {text: 'Sign out'}, together: true},
    ]);
    expect(callsTo(backend, 'tasks.questions.skipQuestion')).toEqual([
      {taskId, number: 2},
    ]);
  });

  it('go back to one answered, to change it before it is told', async () => {
    const {backend} = await mountDock(asking);
    await form('Q1 Where do tokens live?')
      .getByRole('button', {name: 'The OS keychain'})
      .click();
    await expect.element(form('Q2 Which scopes?')).toBeVisible();

    await card().getByRole('button', {name: 'Question before'}).click();
    const first = form('Q1 Where do tokens live?');
    await expect
      .element(first.getByRole('button', {name: 'The OS keychain'}))
      .toHaveAttribute('aria-pressed', 'true');
    await first.getByRole('button', {name: 'A file'}).click();

    // On to the one that waits.
    await expect.element(form('Q2 Which scopes?')).toBeVisible();
    expect(backend.questions[0]?.chosenOptions).toEqual([1]);
    expect(prompts(backend)).toHaveLength(1);
  });

  it('are talked over in the box: the question stays, and the agent hears which is up', async () => {
    const {backend} = await mountDock(asking);
    await card().getByRole('button', {name: 'Next question'}).click();
    await expect.element(form('Q2 Which scopes?')).toBeVisible();

    await say('Why not calendar too?');

    await expect.element(page.getByText('Why not calendar too?')).toBeVisible();
    await expect.element(form('Q2 Which scopes?')).toBeVisible();
    expect(sent(backend)).toMatchObject([
      {text: 'Why not calendar too?', question: {taskId, number: 2}},
    ]);
    expect(backend.questions[1]?.answeredAt).toBeNull();
  });

  it('moves on when the agent records what was agreed', async () => {
    const {backend} = await mountDock(asking);
    await expect.element(form('Q1 Where do tokens live?')).toBeVisible();

    await backend.api.tasks.questions.answerQuestion({
      taskId,
      number: 1,
      answer: {options: [1]},
      together: true,
    });

    await expect.element(form('Q2 Which scopes?')).toBeVisible();
  });

  it('shows the one brought up from the ticket', async () => {
    const {projectId} = await mountDock(asking);

    useChatDock.getState().discuss(projectId, chatId, {taskId, number: 3});

    await expect.element(form('Q3 What is it called?')).toBeVisible();
    await expect.element(card().getByText('3 of 3')).toBeVisible();
  });

  it('says why an answer was refused, keeping the question up', async () => {
    const {backend} = await mountDock(asking);
    await expect.element(form('Q1 Where do tokens live?')).toBeVisible();
    backend.questions.splice(0, 1);

    await form('Q1 Where do tokens live?')
      .getByRole('button', {name: 'A file'})
      .click();

    await expect
      .element(card().getByRole('alert'))
      .toHaveTextContent('The task has no question Q1.');
  });

  it('hold back what you sent before they came up, until the last is answered', async () => {
    const {backend} = await mountDock(asking);
    backend.agentHolds(chatId);
    await say('One moment');
    await say('Then add sign-out');
    await expect.element(page.getByText('· queued')).toBeVisible();
    backend.agentAsks(chatId, taskId, {text: 'And the button?'});

    backend.release(chatId);

    await expect
      .element(page.getByText('· waits for your answers'))
      .toBeVisible();
    const said = () =>
      prompts(backend).map(e => (e.data as {text: string}).text);
    expect(said()).toEqual(['Google auth', 'One moment']);
    const {questions} = backend.api.tasks;
    for (const number of [1, 2, 3]) {
      await questions.skipQuestion({taskId, number});
    }
    expect(said()).toHaveLength(2);
    await questions.answerQuestion({
      taskId,
      number: 4,
      answer: {text: 'Blue'},
      together: true,
    });

    // The answers first, then what waited for them.
    await vi.waitFor(() => expect(said()).toHaveLength(4));
    expect(said()[2]).toContain('The person answered Q4: Blue');
    expect(said()[3]).toBe('Then add sign-out');
    await expect
      .element(page.getByText('· waits for your answers'))
      .not.toBeInTheDocument();
  });

  it('shows answers that wait for the turn to end as answers, not as what the agent reads', async () => {
    const {backend} = await mountDock(asking);
    backend.agentHolds(chatId);
    await say('One moment');
    for (const number of [1, 2]) {
      await backend.api.tasks.questions.answerQuestion({
        taskId,
        number,
        answer: {options: [0]},
        together: true,
      });
    }
    await backend.api.tasks.questions.skipQuestion({taskId, number: 3});

    await expect.element(page.getByText('Answered 2 questions')).toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Send now'}))
      .toBeInTheDocument();
    await expect
      .element(page.getByText(/^The person answered/))
      .not.toBeInTheDocument();
  });
});
