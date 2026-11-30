import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// The design's window.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const main = () => page.getByRole('main');
const section = (name: string) => main().getByRole('region', {name});

/** A turn's steps run a turn later, as the API answers. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

describe('Settings', () => {
  it('shows the agent every session runs on, stopping every turn, and the saved workflows', async () => {
    let defaultId = '';
    const {history} = await renderApp('/settings', b => {
      defaultId = b.workflows[0]!.id;
      b.seedWorkflow('Review heavy');
    });

    await expect
      .element(
        page
          .getByRole('banner')
          .getByRole('heading', {level: 1, name: 'Settings'}),
      )
      .toBeVisible();
    await expect
      .element(section('Agent'))
      .toHaveTextContent(
        'AgentClaude Codeover ACPEvery chat and every work item runs on it. If a turn says it needs you to log in, log in from that turn.',
      );
    await expect
      .element(section('Turns'))
      .toHaveTextContent(
        'TurnsStop every agent’s turn, in every project, and drop what’s queued.Stop all turns',
      );
    await expect
      .element(section('Turns').getByRole('button', {name: 'Stop all turns'}))
      .toBeVisible();
    await expect
      .element(section('Workflows 2'))
      .toHaveTextContent(
        'Workflows2New tasks copy their board from the first saved one, Default. Review heavy is the other.Edit workflows',
      );

    await section('Workflows 2')
      .getByRole('link', {name: 'Edit workflows'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/workflows/${defaultId}`);
  });

  it('says new tasks get no board while no workflow is saved', async () => {
    const {history} = await renderApp('/settings', b => {
      b.workflows.splice(0);
    });

    await expect
      .element(section('Workflows 0'))
      .toHaveTextContent(
        'Workflows0None is saved, so new tasks get no board.Edit workflows',
      );
    await section('Workflows 0')
      .getByRole('link', {name: 'Edit workflows'})
      .click();

    await expect.poll(() => history.location.pathname).toBe('/workflows');
  });

  it('stops every agent’s turn in every project, and drops what was queued', async () => {
    const chats: string[] = [];
    const {backend} = await renderAppAfter(async b => {
      for (const name of ['linkhq', 'pixel']) {
        const {projectId} = withProject(b, name);
        const chat = (await b.api.sessions.createProjectSession({projectId}))
          .id;
        chats.push(chat);
        b.agentHolds(chat);
        void b.api.sessions.sendMessage({sessionId: chat, text: 'Go'});
        await settle();
        void b.api.sessions.sendMessage({sessionId: chat, text: 'Then this'});
        await settle();
      }
      return '/settings';
    });

    await section('Turns')
      .getByRole('button', {name: 'Stop all turns'})
      .click();

    await expect
      .poll(() =>
        backend.calls.filter(c => c.path === 'sessions.stopAllSessions'),
      )
      .toHaveLength(1);
    const [linkhq, pixel] = backend.projects;
    for (const project of [linkhq!, pixel!]) {
      expect(
        await backend.api.sessions.listProjectSessions({projectId: project.id}),
      ).toMatchObject([{status: 'idle', queued: []}]);
    }
    expect(
      backend.events
        .filter(e => e.type === 'stop')
        .map(e => [e.sessionId, e.data]),
    ).toEqual(chats.map(id => [id, {stopReason: 'cancelled'}]));
  });
});
