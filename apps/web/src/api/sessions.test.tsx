import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {useCodingAgents} from '@/api/coding-agents';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useSessionFeed} from './sessions';

/** A chat's feed, and Claude Code's status as the app knows it. */
function Chat({sessionId}: {sessionId: string}) {
  useSessionFeed(sessionId);
  const {data: agents} = useCodingAgents();
  return <p aria-label="Claude Code">{agents[0]!.status}</p>;
}

describe('useSessionFeed', () => {
  it('reads the coding agents again when the agent refuses a turn for want of a login', async () => {
    const {backend} = await renderComponent(async backend => {
      const {projectId} = withProject(backend);
      const chat = await backend.api.sessions.createProjectSession({
        projectId,
      });
      return <Chat sessionId={chat.id} />;
    });
    const status = page.getByLabelText('Claude Code');
    await expect.element(status).toHaveTextContent('ready');

    const [chat] = backend.sessions;
    backend.agentDoes(chat!.id, {
      type: 'event',
      event: 'failed',
      data: {reason: 'error', message: 'Boom.'},
    });
    await expect.element(status).toHaveTextContent('ready');
    backend.agentDoes(chat!.id, {
      type: 'event',
      event: 'failed',
      data: {reason: 'login_required', message: 'Authentication required'},
    });

    await expect.element(status).toHaveTextContent('login');
  });
});
