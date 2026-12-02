import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {withProject} from '@/testing/render-app';
import {ReadOnly} from '../../hooks/read-only';
import {WithItem} from '../../testing/seed';
import {useReview} from '../changes/review-store';
import {ItemChanges} from './ItemChanges';

const initialReview = useReview.getState();

beforeEach(async () => {
  useReview.setState(initialReview, true);
  await page.viewport(1440, 900);
});

/** W1's own changes: a new callback, its client's grant type, and the README. */
const W1 = [
  'diff --git a/README.md b/README.md',
  'index 8888888..9999999 100644',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -3 +3 @@',
  '-Run `pnpm dev`.',
  '+Run `pnpm dev`, then sign in with Google.',
  'diff --git a/src/auth/callback.ts b/src/auth/callback.ts',
  'new file mode 100644',
  'index 0000000..3333333',
  '--- /dev/null',
  '+++ b/src/auth/callback.ts',
  '@@ -0,0 +1,3 @@',
  '+export function callback() {',
  '+  return null;',
  '+}',
  'diff --git a/src/google-client.ts b/src/google-client.ts',
  'index 1111111..2222222 100644',
  '--- a/src/google-client.ts',
  '+++ b/src/google-client.ts',
  '@@ -84,3 +84,4 @@ export class GoogleClient',
  '   async refresh(token: Token) {',
  "-      grant_type: 'refresh',",
  "+      grant_type: 'refresh_token',",
  '+      refresh_token: token.refresh,',
  '     });',
  '',
].join('\n');

/** TUK-1's W1, Google OAuth client, its page's Changes, once `more` has set it up. */
async function openItem(
  more: (b: FakeBackend, taskId: string) => Promise<void> | void = (b, id) =>
    b.setDiff(id, 1, W1),
  {readOnly = false} = {},
) {
  let taskId = '';
  let projectId = '';
  const mounted = await renderComponent(async b => {
    ({projectId} = withProject(b, 'tukod'));
    const task = await b.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    taskId = task.id;
    await b.api.tasks.workItems.addWorkItem({
      taskId,
      title: 'Google OAuth client',
    });
    await more(b, taskId);
    return {
      ui: (
        <ReadOnly value={readOnly ? 'cancelled' : null}>
          <WithItem taskId={taskId} number={1}>
            {({task, board, item}) => (
              <>
                <p>W1’s page</p>
                <ItemChanges task={task} board={board} item={item} />
              </>
            )}
          </WithItem>
        </ReadOnly>
      ),
      route: '/projects/$projectId/tasks/$taskId/items/$number',
      path: `/projects/${projectId}/tasks/${taskId}/items/1`,
    };
  });
  await expect.element(page.getByText('W1’s page')).toBeVisible();
  return {...mounted, taskId, projectId};
}

const changes = () => page.getByRole('region', {name: 'Changes'});
const header = (path: string) =>
  page.getByRole('region', {name: path}).getByRole('button', {name: path});

describe('ItemChanges', () => {
  it('shows the work item’s own changes, the first file open and the rest collapsed', async () => {
    await openItem();

    await expect
      .poll(() => changes().element().firstElementChild!.textContent)
      .toBe('Changes3 files · +6 −2See in Changes');
    expect(
      Array.from(
        changes().element().querySelectorAll('section[aria-label]'),
        s => s.getAttribute('aria-label'),
      ),
    ).toEqual(['README.md', 'src/auth/callback.ts', 'src/google-client.ts']);
    await expect
      .element(header('README.md'))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(header('src/auth/callback.ts'))
      .toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(header('src/google-client.ts'))
      .toHaveAttribute('aria-expanded', 'false');

    await header('src/google-client.ts').click();
    await expect
      .element(page.getByText("grant_type: 'refresh_token',"))
      .toBeVisible();
  });

  it('says a binary file changed with its sizes, before and after, or a deleted one’s before', async () => {
    await openItem((b, id) =>
      b.setDiff(
        id,
        1,
        [
          'diff --git a/public/logo.png b/public/logo.png',
          'index bbbbbbb..ccccccc 100644',
          'Binary files a/public/logo.png and b/public/logo.png differ',
          'diff --git a/public/old.png b/public/old.png',
          'deleted file mode 100644',
          'index ddddddd..0000000',
          'Binary files a/public/old.png and /dev/null differ',
          '',
        ].join('\n'),
        true,
        [
          {path: 'public/logo.png', before: 18_637, after: 22_221},
          {path: 'public/old.png', before: 4096, after: null},
        ],
      ),
    );

    const logo = page.getByRole('region', {name: 'public/logo.png'});
    await expect.element(logo.getByText('Binary file changed')).toBeVisible();
    await expect.element(logo.getByText('18.2 KB → 21.7 KB')).toBeVisible();

    await header('public/old.png').click();

    await expect
      .element(
        page
          .getByRole('region', {name: 'public/old.png'})
          .getByText('Deleted · 4.0 KB'),
      )
      .toBeVisible();
  });

  it('shows nothing while it has changed nothing', async () => {
    const {queryClient} = await openItem(() => {});

    // Once its diff has come, and been drawn,
    await expect
      .poll(() =>
        queryClient
          .getQueryCache()
          .getAll()
          .some(
            q =>
              JSON.stringify(q.queryKey).includes('itemDiff') &&
              q.state.data !== undefined,
          ),
      )
      .toBe(true);
    await new Promise(requestAnimationFrame);

    expect(changes().elements()).toEqual([]);
  });

  it('opens the task’s Changes with it picked', async () => {
    const {history, projectId, taskId} = await openItem();

    await changes().getByRole('link', {name: 'See in Changes'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/changes`);
    expect(history.location.search).toBe('?item=1');
  });

  it('says its agent is working on it, and follows it until its turn ends', async () => {
    let session = '';
    const {backend, taskId} = await openItem((b, id) => {
      b.setDiff(id, 1, W1);
      session = b.addWorkItemSession(id, 1).id;
      b.setStatus(session, 'working');
    });

    await expect
      .element(changes().getByText('updating as Build works'))
      .toBeVisible();

    backend.setDiff(
      taskId,
      1,
      W1.replace('+  return null;', '+  return null;\n+  // signed in').replace(
        '@@ -0,0 +1,3 @@',
        '@@ -0,0 +1,4 @@',
      ),
    );
    backend.setStatus(session, 'idle');

    await expect
      .poll(() => changes().element().firstElementChild!.textContent)
      .toBe('Changes3 files · +7 −2See in Changes');
  });

  it('takes review notes on its lines, for the task’s Changes to send', async () => {
    const {taskId} = await openItem();

    await userEvent.hover(
      page.getByText('Run `pnpm dev`, then sign in with Google.'),
    );
    await page
      .getByRole('button', {name: 'Add a review note on line 3'})
      .last()
      .click();
    await userEvent.type(
      page.getByRole('textbox', {name: 'Review note'}),
      'Say which account.',
    );
    await page.getByRole('button', {name: 'Save note'}).click();

    await expect
      .element(
        page
          .getByRole('region', {name: 'README.md'})
          .getByLabelText('1 review note'),
      )
      .toBeVisible();
    expect(
      useReview
        .getState()
        .notes[taskId]!.map(n => [
          n.number,
          n.path,
          n.side,
          n.line,
          n.code,
          n.text,
        ]),
    ).toEqual([
      [
        1,
        'README.md',
        'new',
        3,
        'Run `pnpm dev`, then sign in with Google.',
        'Say which account.',
      ],
    ]);
  });

  it('takes no notes where the page can only be read', async () => {
    await openItem(undefined, {readOnly: true});

    await expect.element(header('README.md')).toBeVisible();
    expect(
      page.getByRole('button', {name: /Add a review note/}).elements(),
    ).toEqual([]);
  });
});
