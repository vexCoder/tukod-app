import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useChatDock} from '@/stores/chat-dock';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {SessionsCell} from './SessionsCell';

beforeEach(() => useChatDock.setState(useChatDock.getInitialState()));

/**
 * The cell on tukod's board, or at `path`, its list open, with one session
 * working: the one `seed` gives, told the project and its task TUK-1.
 */
async function openOn(
  seed: (
    b: FakeBackend,
    at: {projectId: string; taskId: string},
  ) => Promise<string> | string,
  path?: string,
) {
  let ids!: {projectId: string; taskId: string; sessionId: string};
  const mounted = await renderComponent(async b => {
    const {projectId} = withProject(b, 'tukod');
    const {id: taskId} = await b.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    const sessionId = await seed(b, {projectId, taskId});
    b.setStatus(sessionId, 'working');
    ids = {projectId, taskId, sessionId};
    return {
      ui: <SessionsCell />,
      ...(path === undefined
        ? {
            route: '/projects/$projectId/tasks',
            path: `/projects/${projectId}/tasks`,
          }
        : {route: path}),
    };
  });
  await page.getByRole('button', {name: 'Sessions, 1 running'}).click();
  return {...mounted, ...ids, start: mounted.history.location.pathname};
}

const row = (name: string) =>
  page
    .getByRole('dialog', {name: 'Running sessions'})
    .getByRole('button', {name, exact: true});

/** A new chat with no project. */
const loneChat = async (b: FakeBackend) =>
  (await b.api.sessions.createProjectSession({projectId: null})).id;

describe('SessionsCell', () => {
  it('opens a task’s agent on its task’s page, leaving the chat dock as it is', async () => {
    const {history, projectId, taskId} = await openOn(
      (b, at) => b.addAgentSession(at.taskId).id,
    );
    const dock = useChatDock.getState();

    await row('TUK-1 · Build, working').click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
    expect(useChatDock.getState()).toEqual(dock);
  });

  it('opens a chat of the project open in the dock, staying on the page', async () => {
    const {history, start, projectId, sessionId} = await openOn(
      async (b, at) =>
        (await b.api.sessions.createProjectSession({projectId: at.projectId}))
          .id,
    );

    await row('tukod · Chat, working').click();

    await expect
      .poll(() => useChatDock.getState())
      .toMatchObject({open: true, chats: {[projectId]: sessionId}});
    expect(history.location.pathname).toBe(start);
  });

  it('opens a chat with no project on the workflows’ pages', async () => {
    const {history} = await openOn(loneChat);

    await row('tukod · Chat, working').click();

    await expect.poll(() => history.location.pathname).toBe('/workflows');
  });

  it('stays on the workflows’ page open for a chat with no project', async () => {
    const {history} = await openOn(loneChat, '/workflows/one');

    await row('tukod · Chat, working').click();

    await expect.poll(() => useChatDock.getState().open).toBe(true);
    expect(history.location.pathname).toBe('/workflows/one');
  });
});
