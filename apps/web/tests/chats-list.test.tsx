import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a row's words, line and meta.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const main = () => page.getByRole('main');
const bar = () => page.getByRole('banner');
const dock = () => page.getByRole('complementary', {name: 'Chat'});

const groups = () =>
  main()
    .getByRole('button', {name: /, \d+$/})
    .elements()
    .map(b => b.getAttribute('aria-label'));

/** The text of the chat's row, found by what was first said in it. */
function rowText(title: string): string | null {
  const button = main()
    .getByRole('button', {name: title, exact: true})
    .elements()[0];
  return button?.parentElement?.textContent ?? null;
}

/** A turn's steps run a turn later, as the API answers. */
const settle = () => new Promise(resolve => setTimeout(resolve, 0));

/**
 * linkhq with three chats: the first idle after it answered, the second
 * waiting to run a command, the third thinking with a prompt queued.
 */
async function seedChats(b: FakeBackend, projectId: string) {
  const ids: string[] = [];
  for (let n = 0; n < 3; n += 1) {
    ids.push((await b.api.sessions.createProjectSession({projectId})).id);
  }
  const [idle, waiting, working] = ids as [string, string, string];
  b.agentWill(idle, {
    type: 'message',
    text: 'Wrote down 9 facts and 4 tags. Ask me to change any of them.',
  });
  await b.api.sessions.sendMessage({
    sessionId: idle,
    text: 'Look over the repo and write down what you find.',
  });
  b.agentWill(waiting, {
    type: 'permission',
    toolCallId: 't1',
    title: 'git merge --ff-only feat/LIN-1-work-item-diff',
  });
  void b.api.sessions.sendMessage({
    sessionId: waiting,
    text: 'Merge LIN-1 into dev once its work items are approved',
  });
  b.agentHolds(working, {
    type: 'thought',
    text: 'The board service writes each move into the work item’s own session…',
  });
  void b.api.sessions.sendMessage({
    sessionId: working,
    text: 'How does the board pick which session a column’s agent works in?',
  });
  await settle();
  void b.api.sessions.sendMessage({
    sessionId: working,
    text: 'Then update the workflow docs',
  });
  await settle();
  return {idle, waiting, working};
}

describe('the Chats list', () => {
  it('groups the project’s chats by what each is doing, each with its first words, line, queue and age', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      await seedChats(b, projectId);
      return `/projects/${projectId}/chats`;
    });

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Chats'}))
      .toBeVisible();
    await expect.element(bar().getByText('3', {exact: true})).toBeVisible();
    await expect
      .element(main().getByRole('button', {name: 'Waiting on you, 1'}))
      .toBeVisible();
    expect(groups()).toEqual(['Waiting on you, 1', 'Working, 1', 'Idle, 1']);
    await expect
      .poll(() =>
        rowText('Merge LIN-1 into dev once its work items are approved'),
      )
      .toBe(
        'Merge LIN-1 into dev once its work items are approvedAsks to rungit merge --ff-only feat/LIN-1-work-item-diff—now',
      );
    await expect
      .poll(() =>
        rowText(
          'How does the board pick which session a column’s agent works in?',
        ),
      )
      .toBe(
        'How does the board pick which session a column’s agent works in?Thinking · The board service writes each move into the work item’s own session…1 queued—now',
      );
    await expect
      .poll(() => rowText('Look over the repo and write down what you find.'))
      .toBe(
        'Look over the repo and write down what you find.Wrote down 9 facts and 4 tags. Ask me to change any of them.—now',
      );
    const waiting = main()
      .getByRole('button', {
        name: 'Merge LIN-1 into dev once its work items are approved',
      })
      .element().parentElement!;
    await expect
      .element(page.elementLocator(waiting).getByRole('img', {name: 'waiting'}))
      .toBeVisible();
  });

  it('opens a chat in the dock from its row', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      await seedChats(b, projectId);
      return `/projects/${projectId}/chats`;
    });
    const first = main().getByRole('button', {
      name: 'Look over the repo and write down what you find.',
    });

    await first.click();

    await expect
      .element(
        dock().getByRole('log', {
          name: 'Look over the repo and write down what you find.',
        }),
      )
      .toBeVisible();
    await expect
      .element(
        dock()
          .getByRole('log')
          .getByText(
            'Wrote down 9 facts and 4 tags. Ask me to change any of them.',
          ),
      )
      .toBeVisible();
    await expect.element(first).toHaveAttribute('aria-current', 'page');
  });

  it('moves a chat up to Waiting on you as it starts waiting on you', async () => {
    let chat = '';
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      chat = (await b.api.sessions.createProjectSession({projectId})).id;
      b.agentHolds(chat);
      void b.api.sessions.sendMessage({sessionId: chat, text: 'Migrate it'});
      await settle();
      return `/projects/${projectId}/chats`;
    });
    await expect
      .poll(() => rowText('Migrate it'))
      .toBe('Migrate itThinking…—now');
    expect(groups()).toEqual(['Working, 1']);

    backend.agentDoes(chat, {
      type: 'permission',
      toolCallId: 't9',
      title: 'pnpm db:migrate',
    });

    await expect.poll(groups).toEqual(['Waiting on you, 1']);
    await expect
      .poll(() => rowText('Migrate it'))
      .toBe('Migrate itAsks to runpnpm db:migrate—now');
  });

  it('makes a new chat from the chat’s own +, and lists it', async () => {
    let projectId = '';
    const {backend} = await renderAppAfter(async b => {
      projectId = withProject(b).projectId;
      const chat = await b.api.sessions.createProjectSession({projectId});
      await b.api.sessions.sendMessage({sessionId: chat.id, text: 'Plan it'});
      return `/projects/${projectId}/chats`;
    });
    await expect
      .element(main().getByRole('button', {name: 'Idle, 1'}))
      .toBeVisible();
    await page.getByRole('button', {name: 'Chat'}).click();
    await expect
      .element(dock().getByRole('log', {name: 'Plan it'}))
      .toBeVisible();

    await dock().getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(dock().getByRole('log', {name: 'New chat'}))
      .toBeVisible();
    expect(
      backend.calls.filter(c => c.path === 'sessions.createProjectSession'),
    ).toEqual([{path: 'sessions.createProjectSession', input: {projectId}}]);
    await expect
      .element(main().getByRole('button', {name: 'Idle, 2'}))
      .toBeVisible();
    await expect.element(bar().getByText('2', {exact: true})).toBeVisible();
  });

  it('shows the way to start a chat while the project has none', async () => {
    let projectId = '';
    const {backend} = await renderApp('/', b => {
      projectId = withProject(b).projectId;
    });
    await page
      .getByRole('navigation', {name: 'linkhq pages'})
      .getByRole('link', {name: /Chats/})
      .click();

    await expect
      .element(main().getByRole('heading', {name: 'No chats yet'}))
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    await main().getByRole('button', {name: 'New chat'}).click();

    await expect
      .element(dock().getByRole('log', {name: 'New chat'}))
      .toBeVisible();
    expect(backend.sessions).toMatchObject([{projectId, workItemId: null}]);
    await expect
      .element(main().getByRole('button', {name: 'Idle, 1'}))
      .toBeVisible();
  });
});
