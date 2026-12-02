import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {SessionEvent} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {WorkItemContext} from './WorkItemContext';

/** The board's named agents, as the default workflow has them. */
const AGENTS = (buildId: string) => [
  {id: buildId, name: 'Build'},
  {id: 'agent-reviewer', name: 'Reviewer'},
];

/** One usage update in a session's stream, as the agent sends it. */
const usage = (sessionId: string, used: number, size: number) =>
  ({
    id: `usage-${used}`,
    sessionId,
    type: 'usage',
    data: {sessionUpdate: 'usage_update', used, size},
    createdAt: new Date(),
  }) as unknown as SessionEvent;

/** W1 of TUK-1, worked in Build's session, its stream holding `events`. */
async function mountContext(
  events: (sessionId: string) => SessionEvent[] = () => [],
  setup?: (backend: FakeBackend, sessionId: string) => Promise<void> | void,
) {
  let sessionId = '';
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend, 'tukod');
    const task = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    await backend.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'Refresh tokens',
      description: '',
      goals: [],
      tagIds: [],
    });
    const session = backend.addWorkItemSession(task.id, 1);
    sessionId = session.id;
    await setup?.(backend, sessionId);
    return (
      <div style={{marginLeft: 420, width: 280}}>
        <WorkItemContext
          item={{
            number: 1,
            sessions: [
              {id: sessionId, agentId: session.agentId, agent: 'claude-code'},
            ],
          }}
          agents={AGENTS(session.agentId!)}
          feeds={{[sessionId]: {events: events(sessionId)}}}
        />
      </div>
    );
  });
  return {...mounted, sessionId};
}

const entry = () =>
  page.getByRole('button', {name: /^Build · Claude Code on W1/});
const breakdown = () =>
  page.getByRole('region', {name: 'Context of Claude Code on W1'});
const reads = (backend: FakeBackend) =>
  backend.calls.filter(call => call.path === 'sessions.readContext');

describe('WorkItemContext', () => {
  beforeEach(async () => {
    // A desktop window: the breakdown opens beside the properties, over the page.
    await page.viewport(1280, 800);
  });

  it('shows nothing while no session works the work item', async () => {
    await renderComponent(() => (
      <WorkItemContext
        item={{number: 1, sessions: []}}
        agents={AGENTS('agent-build')}
        feeds={{}}
      />
    ));

    await expect
      .element(page.getByRole('region', {name: 'Context'}))
      .not.toBeInTheDocument();
  });

  it('shows each session’s live total before its context is read', async () => {
    await mountContext(id => [usage(id, 19_334, 1_000_000)]);

    await expect
      .element(page.getByRole('region', {name: 'Context'}))
      .toBeVisible();
    await expect
      .element(entry())
      .toHaveAccessibleName('Build · Claude Code on W1, 2% used');
    await expect.element(page.getByText(/not read yet/)).toBeVisible();
  });

  it('reads a session’s context when asked, then says when', async () => {
    const {backend, sessionId} = await mountContext();

    await page.getByRole('button', {name: 'Read', exact: true}).click();

    await expect.element(page.getByText('read just now')).toBeVisible();
    expect(reads(backend)).toEqual([
      {path: 'sessions.readContext', input: {sessionId}},
    ]);
    // Its bar is coloured by the report's rows, then its buffer.
    expect(
      [...document.querySelectorAll('[data-bar] [data-segment]')].map(segment =>
        segment.getAttribute('data-segment'),
      ),
    ).toEqual(['gray', 'blue', 'buffer']);
    // Its share is the report's while the agent gives no live total.
    await expect
      .element(entry())
      .toHaveAccessibleName('Build · Claude Code on W1, 54% used');
  });

  it('opens a read context’s breakdown, and reads it again on Refresh', async () => {
    const {backend, sessionId} = await mountContext();
    await page.getByRole('button', {name: 'Read', exact: true}).click();
    await expect.element(page.getByText('read just now')).toBeVisible();

    await entry().click();

    await expect.element(breakdown()).toBeVisible();
    await expect
      .element(breakdown().getByRole('listitem').filter({hasText: 'Messages'}))
      .toHaveTextContent('Messages534.3K53%');
    await expect.element(breakdown().getByText('Read just now')).toBeVisible();
    await breakdown().getByRole('button', {name: 'Refresh'}).click();

    await expect.poll(() => reads(backend)).toHaveLength(2);
    expect(reads(backend)[1]).toEqual({
      path: 'sessions.readContext',
      input: {sessionId},
    });
  });

  it('offers to read a context never read, from its breakdown', async () => {
    const {backend} = await mountContext(id => [usage(id, 19_334, 1_000_000)]);

    await entry().click();
    await expect
      .element(breakdown().getByText('19.3K of 1M tokens'))
      .toBeVisible();
    await breakdown().getByRole('button', {name: 'Read context'}).click();

    await expect.poll(() => reads(backend)).toHaveLength(1);
    await expect
      .element(breakdown().getByRole('list', {name: 'What fills it'}))
      .toBeVisible();
  });

  it('says so when the agent can’t tell what fills its context', async () => {
    await mountContext(
      id => [usage(id, 19_334, 1_000_000)],
      backend => {
        backend.context = null;
      },
    );

    await entry().click();
    await breakdown().getByRole('button', {name: 'Read context'}).click();

    await expect
      .element(
        breakdown().getByText(/^This agent doesn’t say what fills its context/),
      )
      .toBeVisible();
  });

  it('shows the live total beside a reading from a while ago', async () => {
    await mountContext(
      id => [usage(id, 610_000, 1_000_000)],
      async (backend, sessionId) => {
        // Its context was read two hours ago.
        await backend.api.sessions.readContext({sessionId});
        backend.events.findLast(e => e.type === 'context')!.createdAt =
          new Date(Date.now() - 2 * 60 * 60_000);
      },
    );

    await expect.element(page.getByText('read 2 h ago')).toBeVisible();
    await entry().click();

    await expect
      .element(breakdown().getByText('Read 2 h ago · 61% now'))
      .toBeVisible();
  });
});
