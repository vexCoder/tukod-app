import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {SessionEvent} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {ChatContext} from './ChatContext';

/** One usage update in a session's stream, as the agent sends it. */
const usage = (sessionId: string, used: number, size: number) =>
  ({
    id: `usage-${used}`,
    sessionId,
    type: 'usage',
    data: {sessionUpdate: 'usage_update', used, size},
    createdAt: new Date(),
  }) as unknown as SessionEvent;

/** The project's chat, its stream holding `events`. */
async function mountChat(
  events: (sessionId: string) => SessionEvent[] = () => [],
  setup?: (backend: FakeBackend) => void,
) {
  let sessionId = '';
  const mounted = await renderComponent(async backend => {
    setup?.(backend);
    const {projectId} = withProject(backend, 'tukod');
    sessionId = (await backend.api.sessions.createProjectSession({projectId}))
      .id;
    return (
      <div style={{display: 'flex', justifyContent: 'flex-end', width: 900}}>
        <ChatContext
          sessionId={sessionId}
          who="Chat 1"
          events={events(sessionId)}
        />
      </div>
    );
  });
  return {...mounted, sessionId};
}

const chip = (name: string) => page.getByRole('button', {name});
const breakdown = () => page.getByRole('region', {name: 'Context of Chat 1'});

describe('ChatContext', () => {
  beforeEach(async () => {
    await page.viewport(1280, 800);
  });

  it('shows a dash until the agent says how full its window is, offering to read it', async () => {
    await mountChat();

    await chip('Context, not known yet').click();

    await expect
      .element(breakdown().getByRole('button', {name: 'Read context'}))
      .toBeVisible();
  });

  it('shows the live share, and drops the breakdown below on a press', async () => {
    await mountChat(id => [
      usage(id, 12_000, 1_000_000),
      usage(id, 19_334, 1_000_000),
    ]);

    await chip('Context, 2% used').click();

    await expect.element(breakdown()).toBeVisible();
    await expect
      .element(breakdown().getByText('19.3K of 1M tokens'))
      .toBeVisible();
    await expect
      .element(breakdown().getByRole('button', {name: 'Read context'}))
      .toBeVisible();
  });

  it('reads the chat’s context from its breakdown', async () => {
    const {backend, sessionId} = await mountChat(id => [
      usage(id, 19_334, 1_000_000),
    ]);
    await chip('Context, 2% used').click();

    await breakdown().getByRole('button', {name: 'Read context'}).click();

    await expect
      .element(breakdown().getByRole('list', {name: 'What fills it'}))
      .toBeVisible();
    await expect.element(breakdown().getByText('Read just now')).toBeVisible();
    expect(
      backend.calls.filter(call => call.path === 'sessions.readContext'),
    ).toEqual([{path: 'sessions.readContext', input: {sessionId}}]);
  });

  it('says so when the chat’s agent can’t tell what fills its context', async () => {
    await mountChat(
      id => [usage(id, 19_334, 1_000_000)],
      backend => {
        backend.context = null;
      },
    );
    await chip('Context, 2% used').click();

    await breakdown().getByRole('button', {name: 'Read context'}).click();

    await expect
      .element(
        breakdown().getByText(/^This agent doesn’t say what fills its context/),
      )
      .toBeVisible();
    await expect
      .element(breakdown().getByText('Live from its last turn'))
      .toBeVisible();
  });
});
