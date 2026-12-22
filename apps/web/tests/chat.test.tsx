import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderApp, withProject} from '@/testing/render-app';

const dock = () => page.getByRole('complementary', {name: 'Chat'});
const log = () => dock().getByRole('log');
const composer = () => dock().getByRole('textbox', {name: 'Message'});

/** The app on the project's tasks, with the chat docked. */
async function openDock(
  setup?: (backend: FakeBackend, projectId: string) => void,
  {closed = false}: {closed?: boolean} = {},
) {
  let id = '';
  const app = await renderApp('/', b => {
    id = withProject(b).projectId;
    setup?.(b, id);
  });
  if (closed) return {...app, projectId: id};
  await page.getByRole('button', {name: 'Chat'}).click();
  await expect.element(dock()).toBeVisible();
  return {...app, projectId: id};
}

describe('the chat dock', () => {
  it('opens from the window bar, making the project’s first chat', async () => {
    const {backend, projectId} = await openDock();

    await expect
      .element(dock().getByRole('button', {name: 'Chat: New chat'}))
      .toBeVisible();
    expect(backend.sessions).toMatchObject([{projectId, taskId: null}]);
    await page.getByRole('button', {name: 'Chat'}).click();
    await expect.element(dock()).not.toBeInTheDocument();
  });

  it('sends what you type with where you are, unseen, and shows the agent’s answer', async () => {
    const {backend} = await openDock((b, projectId) => {
      b.sessions.push({
        id: 'chat-1',
        projectId,
        taskId: null,
        story: false,
        agentId: null,
        agent: 'claude-code',
        agentSessionId: null,
        clearedAt: null,
        mode: null,
        model: null,
        effort: null,
        autoCompact: null,
        told: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      b.agentWill(
        'chat-1',
        {
          type: 'event',
          event: 'tool_call',
          data: {
            toolCallId: 't1',
            title: 'Read',
            kind: 'read',
            status: 'completed',
            locations: [{path: 'W:\\work\\board.service.ts'}],
          },
        },
        {
          type: 'message',
          text: 'Each column says which session its agent works in.',
        },
      );
    });

    await composer().fill('How does the board pick a session?');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(log().getByText('How does the board pick a session?'))
      .toBeVisible();
    await expect.element(log().getByText('board.service.ts')).toBeVisible();
    await expect
      .element(
        log().getByText('Each column says which session its agent works in.'),
      )
      .toBeVisible();
    // Neither the page nor a plain end of the turn shows.
    expect(
      log()
        .getByText(/the project's board/)
        .elements(),
    ).toEqual([]);
    expect(log().getByText('Done', {exact: true}).elements()).toEqual([]);
    await expect.element(composer()).toHaveValue('');
    expect(
      backend.calls.find(c => c.path === 'sessions.sendMessage')?.input,
    ).toEqual({
      sessionId: 'chat-1',
      text: 'How does the board pick a session?',
      whenBusy: 'queue',
      view: "the project's board",
    });
  });

  it('names the chat by its first message, in the dock and its list', async () => {
    await openDock();

    await composer().fill('Plan the k8s deploy\nfor LinkHQ');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(dock().getByRole('button', {name: 'Chat: Plan the k8s deploy'}))
      .toBeVisible();
    await expect
      .element(dock().getByRole('log', {name: 'Plan the k8s deploy'}))
      .toBeVisible();
  });

  it('streams the agent’s words as they come, then keeps the whole message', async () => {
    const {backend} = await openDock();
    const [chat] = backend.sessions;
    backend.agentHolds(chat!.id, {
      type: 'text',
      kind: 'message',
      text: 'Each column ',
    });

    await composer().fill('Go');
    await userEvent.keyboard('{Enter}');
    await expect.element(log().getByText('Each column')).toBeVisible();

    backend.agentDoes(chat!.id, {
      type: 'message',
      text: 'Each column keeps its own.',
    });
    backend.release(chat!.id);

    await expect
      .element(log().getByText('Each column keeps its own.'))
      .toBeVisible();
    expect(
      log().getByText('Each column', {exact: true}).elements(),
    ).toHaveLength(0);
  });

  it('shows what the agent has said so far when the dock opens partway through', async () => {
    const {backend} = await openDock(
      (b, projectId) => {
        void b.api.sessions.createProjectSession({projectId}).then(chat => {
          b.agentHolds(chat.id, {
            type: 'text',
            kind: 'message',
            text: 'Halfway there',
          });
          void b.api.sessions.sendMessage({sessionId: chat.id, text: 'Go'});
        });
      },
      {closed: true},
    );

    await page.getByRole('button', {name: 'Chat'}).click();

    await expect.element(log().getByText('Halfway there')).toBeVisible();
    backend.release(backend.sessions[0]!.id);
  });

  it('queues what you send while the agent works, and stops the turn', async () => {
    const {backend} = await openDock();
    const [chat] = backend.sessions;
    backend.agentHolds(chat!.id);

    await composer().fill('First');
    await userEvent.keyboard('{Enter}');
    await expect.element(dock().getByText('working')).toBeVisible();
    await composer().fill('Then update the docs');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(dock().getByText('Then update the docs'))
      .toBeVisible();
    await dock().getByRole('button', {name: 'Stop'}).click();

    await expect.element(log().getByText('Stopped')).toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'sessions.stopSession'),
    ).toHaveLength(1);
  });

  it('asks you before the agent runs what needs leave, and tells it your answer', async () => {
    const {backend} = await openDock();
    const [chat] = backend.sessions;
    backend.agentWill(chat!.id, {
      type: 'permission',
      toolCallId: 't9',
      title: 'pnpm db:migrate',
    });

    await composer().fill('Migrate');
    await userEvent.keyboard('{Enter}');
    await log().getByRole('button', {name: 'Allow'}).click();

    await expect.element(log().getByText('Allowed')).toBeVisible();
    expect(
      backend.calls.find(c => c.path === 'sessions.answerPermission')?.input,
    ).toEqual({
      sessionId: chat!.id,
      toolCallId: 't9',
      decision: 'allow',
    });
  });

  it('makes a new chat, and switches back to the one before', async () => {
    const {backend} = await openDock();
    const [first] = backend.sessions;
    await composer().fill('In the first');
    await userEvent.keyboard('{Enter}');
    await expect.element(log().getByText('In the first')).toBeVisible();

    await dock().getByRole('button', {name: 'New chat'}).click();
    await expect
      .element(dock().getByRole('log', {name: 'New chat'}))
      .toBeVisible();
    expect(log().getByText('In the first').elements()).toHaveLength(0);

    await dock().getByRole('button', {name: 'Chat: New chat'}).click();
    await page.getByRole('option', {name: /^In the first/}).click();
    await expect.element(log().getByText('In the first')).toBeVisible();
    expect(backend.sessions.map(s => s.id)).toEqual([
      first!.id,
      expect.any(String),
    ]);
  });

  it('finds a chat in its switcher by any part of its name, and opens it with Enter', async () => {
    const {backend} = await openDock();
    await composer().fill('Plan the k8s deploy');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(dock().getByRole('button', {name: 'Chat: Plan the k8s deploy'}))
      .toBeVisible();
    await dock().getByRole('button', {name: 'New chat'}).click();
    await composer().fill('Review the notes');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(dock().getByRole('button', {name: 'Chat: Review the notes'}))
      .toBeVisible();

    await dock().getByRole('button', {name: 'Chat: Review the notes'}).click();
    await page.getByRole('combobox', {name: 'Find a chat'}).fill('k8s');
    await expect
      .poll(() =>
        page
          .getByRole('dialog', {name: 'Chats'})
          .getByRole('option')
          .elements()
          .map(o => o.getAttribute('aria-label') ?? o.textContent),
      )
      .toEqual(['New chat', 'Plan the k8s deploy, idle']);
    await userEvent.keyboard('{ArrowDown}{Enter}');

    await expect
      .element(dock().getByRole('log', {name: 'Plan the k8s deploy'}))
      .toBeVisible();
    expect(backend.sessions).toHaveLength(2);
  });

  it('deletes a chat from its row in the switcher, after asking', async () => {
    const {backend} = await openDock();
    const [first] = backend.sessions;
    await composer().fill('Plan the k8s deploy');
    await userEvent.keyboard('{Enter}');
    await dock().getByRole('button', {name: 'New chat'}).click();
    await expect
      .element(dock().getByRole('button', {name: 'Chat: New chat'}))
      .toBeVisible();

    await dock().getByRole('button', {name: 'Chat: New chat'}).click();
    const row = page.getByRole('option', {name: 'Plan the k8s deploy, idle'});
    await row.hover();
    await row
      .getByRole('button', {name: 'Plan the k8s deploy’s actions'})
      .click();
    await page.getByRole('menuitem', {name: 'Delete chat…'}).click();
    await page
      .getByRole('alertdialog', {name: 'Delete this chat?'})
      .getByRole('button', {name: 'Delete chat'})
      .click();

    await expect
      .poll(() => backend.sessions.map(s => s.id))
      .not.toContain(first!.id);
    await expect
      .element(dock().getByRole('log', {name: 'New chat'}))
      .toBeVisible();
  });

  it('shows how full the chat’s context is once its agent says, and breaks it down when read', async () => {
    await page.viewport(1440, 900);
    const {backend} = await openDock();
    const [chat] = backend.sessions;
    await expect
      .element(dock().getByRole('button', {name: 'Context, not known yet'}))
      .toBeVisible();

    backend.agentDoes(chat!.id, {
      type: 'event',
      event: 'usage',
      data: {sessionUpdate: 'usage_update', used: 19_334, size: 1_000_000},
    });

    const chip = dock().getByRole('button', {name: 'Context, 2% used'});
    await chip.click();
    const breakdown = page.getByRole('region', {
      name: 'Context of New chat',
    });
    await breakdown.getByRole('button', {name: 'Read context'}).click();

    await expect
      .element(breakdown.getByRole('list', {name: 'What fills it'}))
      .toBeVisible();
    await expect.element(breakdown.getByText('54%')).toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'sessions.readContext'),
    ).toEqual([{path: 'sessions.readContext', input: {sessionId: chat!.id}}]);
  });

  it('picks its coding agent before the first message, then names it in the head', async () => {
    await page.viewport(1440, 900);
    const {backend} = await openDock();
    await expect
      .element(dock().getByRole('button', {name: 'Coding agent: Claude Code'}))
      .toBeVisible();

    await dock()
      .getByRole('button', {name: 'Coding agent: Claude Code'})
      .click();
    await page.getByRole('menuitemradio', {name: 'Antigravity'}).click();

    await expect
      .element(composer())
      .toHaveAttribute('placeholder', 'Message Antigravity…');
    expect(backend.sessions[0]).toMatchObject({agent: 'antigravity'});
    await composer().fill('Look around');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(dock().getByRole('button', {name: /^Coding agent/}))
      .not.toBeInTheDocument();
    await expect
      .element(dock().getByText('Antigravity', {exact: true}))
      .toBeVisible();
    expect(
      dock()
        .getByRole('group', {name: 'Chat settings'})
        .getByRole('button')
        .elements()
        .map(e => e.getAttribute('aria-label')),
    ).toEqual([
      'Mode: Default mode',
      'Model: Default model',
      'Effort: Default effort',
    ]);
  });

  it('changes the mode and model between messages, applied from the next', async () => {
    await page.viewport(1440, 900);
    const {backend} = await openDock(b => {
      b.codingAgents[0]!.defaults.model = 'opus';
    });
    const [chat] = backend.sessions;
    await composer().fill('First');
    await userEvent.keyboard('{Enter}');
    await expect.element(log().getByText('First')).toBeVisible();

    await dock().getByRole('button', {name: 'Model: Opus'}).click();
    await page
      .getByRole('menuitemradio', {name: 'Sonnet', exact: true})
      .click();
    await dock().getByRole('button', {name: 'Mode: Default mode'}).click();
    await page.getByRole('menuitemradio', {name: 'Plan', exact: true}).click();

    await expect
      .element(dock().getByRole('button', {name: 'Mode: Plan'}))
      .toBeVisible();
    await expect
      .element(dock().getByRole('button', {name: 'Model: Sonnet'}))
      .toBeVisible();
    expect(backend.calls.filter(c => c.path === 'sessions.updateChat')).toEqual(
      [
        {
          path: 'sessions.updateChat',
          input: {sessionId: chat!.id, model: 'sonnet'},
        },
        {
          path: 'sessions.updateChat',
          input: {sessionId: chat!.id, mode: 'plan'},
        },
      ],
    );
    expect(backend.sessions[0]).toMatchObject({
      agent: 'claude-code',
      mode: 'plan',
      model: 'sonnet',
    });
  });

  it('says a started chat can’t go on while its agent isn’t signed in, and opens Settings', async () => {
    await page.viewport(1440, 900);
    const {history} = await openDock((b, projectId) => {
      b.sessions.push({
        id: 'chat-1',
        projectId,
        taskId: null,
        story: false,
        agentId: null,
        agent: 'antigravity',
        agentSessionId: 'agy-1',
        clearedAt: null,
        mode: null,
        model: null,
        effort: null,
        autoCompact: null,
        told: null,
        createdAt: new Date(),
        updatedAt: new Date(),
      });
      Object.assign(b.codingAgents[1]!, {
        status: 'login',
        options: null,
        readAt: null,
      });
    });

    await expect
      .element(dock())
      .toMatchTextContent(
        /Antigravity isn't signed in\. Log in to Antigravity first, then come back to this chat\.Open Settings →$/,
      );
    await expect.element(composer()).not.toBeInTheDocument();
    await dock().getByRole('link', {name: 'Open Settings →'}).click();

    await expect.poll(() => history.location.pathname).toBe('/settings');
  });

  it('sends a new chat’s agent that isn’t signed in to Settings to log in', async () => {
    await page.viewport(1440, 900);
    const {history} = await openDock(b => b.signOut('antigravity'));

    await dock()
      .getByRole('button', {name: 'Coding agent: Claude Code'})
      .click();
    await page.getByRole('menuitem', {name: 'Log in in Settings'}).click();

    await expect.poll(() => history.location.pathname).toBe('/settings');
  });
});

describe('which chats the dock holds', () => {
  it('on a project’s pages, the project’s; on the workflows’, those with no project', async () => {
    const {backend, projectId} = await openDock();
    await expect
      .element(dock().getByRole('note', {name: 'Where this chat runs'}))
      .toHaveTextContent('linkhq·W:\\work\\linkhq');

    await page.getByRole('link', {name: 'Workflows'}).click();
    await expect
      .element(dock().getByRole('note', {name: 'Where this chat runs'}))
      .toHaveTextContent('tukod·C:\\Users\\you\\AppData\\Roaming\\tukod');
    // An empty chat is opened again rather than another made.
    await composer().fill('Shape a workflow');
    await userEvent.keyboard('{Enter}');
    await expect.element(log().getByText('Shape a workflow')).toBeVisible();
    await dock().getByRole('button', {name: 'New chat'}).click();

    await expect.poll(() => backend.sessions.length).toBe(3);
    expect(backend.sessions.map(s => s.projectId)).toEqual([
      projectId,
      null,
      null,
    ]);
  });
});
