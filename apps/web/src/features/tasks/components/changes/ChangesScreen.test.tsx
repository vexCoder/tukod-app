import {useSearch} from '@tanstack/react-router';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {withProject} from '@/testing/render-app';
import {callsTo} from '../../testing/seed';
import {ChangesScreen} from './ChangesScreen';
import {useReview} from './review-store';

const initialReview = useReview.getState();

beforeEach(async () => {
  useReview.setState(initialReview, true);
  await page.viewport(1440, 900);
});

/** W1's own changes: its client's grant type, and a new callback. */
const W1 = [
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

/** W2's own: the callback exported. */
const W2 = [
  'diff --git a/src/index.ts b/src/index.ts',
  'index 4444444..5555555 100644',
  '--- a/src/index.ts',
  '+++ b/src/index.ts',
  '@@ -1,2 +1,3 @@',
  " export {GoogleClient} from './google-client';",
  "+export {callback} from './auth/callback';",
  " export {start} from './start';",
  '',
].join('\n');

/** What no work item made: an install's lockfile, and the README edited by hand. */
const LOOSE = [
  'diff --git a/README.md b/README.md',
  'index 8888888..9999999 100644',
  '--- a/README.md',
  '+++ b/README.md',
  '@@ -3 +3 @@',
  '-Run `pnpm dev`.',
  '+Run `pnpm dev`, then sign in with Google.',
  'diff --git a/pnpm-lock.yaml b/pnpm-lock.yaml',
  'index 6666666..7777777 100644',
  '--- a/pnpm-lock.yaml',
  '+++ b/pnpm-lock.yaml',
  '@@ -10,2 +10,4 @@ packages:',
  '   /zod@3.23.8:',
  '+  /google-auth-library@9.0.0:',
  '+    resolution: {integrity: sha512-abc}',
  '     dev: false',
  '',
].join('\n');

/** A logo made bigger, and a new icon: binary files, which git only says differ. */
const BINARY = [
  'diff --git a/public/icon.png b/public/icon.png',
  'new file mode 100644',
  'index 0000000..aaaaaaa',
  'Binary files /dev/null and b/public/icon.png differ',
  'diff --git a/public/logo.png b/public/logo.png',
  'index bbbbbbb..ccccccc 100644',
  'Binary files a/public/logo.png and b/public/logo.png differ',
  '',
].join('\n');

/** Their sizes in bytes, as the diff gives them. */
const BINARIES = [
  {path: 'public/icon.png', before: null, after: 812},
  {path: 'public/logo.png', before: 18_637, after: 22_221},
];

/** The combined folder from where it started: everything, in git's order. */
const WHOLE = LOOSE + W1 + W2;

/**
 * The page reads its work item from the link, as the app's route does, and
 * fills a page area of a fixed height, as the app's frame gives it.
 */
function Routed({projectId, taskId}: {projectId: string; taskId: string}) {
  const search = useSearch({strict: false}) as {item?: unknown};
  const item = Number(search.item);
  return (
    <div style={{height: 'calc(100vh - 60px)'}}>
      <ChangesScreen
        projectId={projectId}
        taskId={taskId}
        item={Number.isInteger(item) && item > 0 ? item : undefined}
      />
    </div>
  );
}

/**
 * tukod's TUK-1, Google auth, with W1 Google OAuth client in no milestone
 * and W2 Callback route in M1, once `more` has set it up; open on its
 * Changes at `query`.
 */
async function openChanges(
  more: (b: FakeBackend, taskId: string) => Promise<void> | void = (b, id) => {
    b.setDiff(id, 'task', WHOLE);
    b.setDiff(id, 1, W1);
    b.setDiff(id, 2, W2);
  },
  query = '',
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
    await b.api.tasks.milestones.addMilestone({taskId, title: 'Sign in'});
    await b.api.tasks.workItems.addWorkItem({
      taskId,
      title: 'Google OAuth client',
    });
    await b.api.tasks.workItems.addWorkItem({
      taskId,
      title: 'Callback route',
      milestone: 1,
    });
    await more(b, taskId);
    return {
      ui: <Routed projectId={projectId} taskId={taskId} />,
      route: '/projects/$projectId/tasks/$taskId/changes',
      path: `/projects/${projectId}/tasks/${taskId}/changes${query}`,
    };
  });
  await expect
    .element(page.getByRole('option', {name: 'Whole task'}))
    .toBeVisible();
  return {...mounted, taskId, projectId};
}

const bar = () => page.getByRole('banner', {name: 'Window bar'});
const option = (name: string) => page.getByRole('option', {name});
const right = (name: string) => page.getByRole('region', {name});
const file = (path: string) => page.getByRole('region', {name: path});
/** What the right side's head says now. */
const headOf = (side: string) =>
  right(side).element().querySelector('header')?.textContent;
const filesIn = (side: string) =>
  Array.from(right(side).element().querySelectorAll('section[aria-label]'), s =>
    s.getAttribute('aria-label'),
  );
const optionTexts = () =>
  page
    .getByRole('option')
    .elements()
    .map(o => o.textContent);
const itemOf = (history: {location: {search: string}}) =>
  new URLSearchParams(history.location.search).get('item');

describe('ChangesScreen', () => {
  it('opens on the whole task: its files from where it started, and the work items down the left in plan order', async () => {
    await openChanges();

    await expect
      .poll(() => bar().element().textContent)
      .toBe('Changes5 files · +9 −2');
    // W2 is in a milestone, W1 in none, so W2 first.
    await expect
      .poll(optionTexts)
      .toEqual([
        'Whole task+9−2',
        'W2Callback route+1−0',
        'W1Google OAuth client+5−1',
        'Not from a work item2 files',
      ]);
    expect(option('Whole task').element().getAttribute('aria-selected')).toBe(
      'true',
    );
    await expect
      .element(right('Whole task').getByRole('heading', {name: 'Whole task'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          "TUK-1's combined folder, against dev @ 3f9c2a1, where it started",
        ),
      )
      .toBeVisible();
    expect(filesIn('Whole task')).toEqual([
      'README.md',
      'pnpm-lock.yaml',
      'src/auth/callback.ts',
      'src/google-client.ts',
      'src/index.ts',
    ]);
  });

  it('shows each work item’s counts as they are from the first, never ticking up from nothing', async () => {
    await openChanges((b, id) => {
      b.setDiff(id, 'task', WHOLE);
      b.setDiff(id, 1, W1);
      b.setDiff(id, 2, W2);
      // A work item's diff takes a snapshot of its folder first: it comes later.
      const itemDiff = b.api.tasks.workItems.itemDiff;
      b.api.tasks.workItems.itemDiff = async input => {
        await new Promise(done => setTimeout(done, 300));
        return itemDiff(input);
      };
    });

    expect(optionTexts()).toEqual([
      'Whole task+9−2',
      'W2Callback route+1−0',
      'W1Google OAuth client+5−1',
      'Not from a work item2 files',
    ]);
  });

  it('names the work item each of the whole task’s files comes from, and picks it', async () => {
    const {history} = await openChanges();

    expect(
      file('README.md').getByRole('button', {name: /^W\d$/}).elements(),
    ).toEqual([]);
    await file('src/index.ts').getByRole('button', {name: 'W2'}).click();

    await expect.element(right('W2 Callback route')).toBeVisible();
    expect(itemOf(history)).toBe('2');
  });

  it('picks a work item into the link and shows its own changes, ↑ and ↓ moving through the list', async () => {
    const {history} = await openChanges();

    await option('W1 Google OAuth client').click();

    expect(itemOf(history)).toBe('1');
    const w1 = right('W1 Google OAuth client');
    await expect
      .element(w1.getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    await expect
      .poll(() => headOf('W1 Google OAuth client'))
      .toBe('W1Google OAuth clientTo do2 files · +5 −1');
    expect(filesIn('W1 Google OAuth client')).toEqual([
      'src/auth/callback.ts',
      'src/google-client.ts',
    ]);

    await userEvent.keyboard('{ArrowUp}');
    await expect.element(right('W2 Callback route')).toBeVisible();
    expect(itemOf(history)).toBe('2');
    await userEvent.keyboard('{ArrowDown}{ArrowDown}');
    await expect.element(right('Not from a work item')).toBeVisible();
    expect(itemOf(history)).toBeNull();
    expect(filesIn('Not from a work item')).toEqual([
      'README.md',
      'pnpm-lock.yaml',
    ]);
    await option('Whole task').click();
    await expect.element(right('Whole task')).toBeVisible();
    expect(itemOf(history)).toBeNull();
  });

  it('opens on the work item the link picks, at its top', async () => {
    await openChanges(undefined, '?item=2');

    await expect.element(right('W2 Callback route')).toBeVisible();
    expect(
      option('W2 Callback route').element().getAttribute('aria-selected'),
    ).toBe('true');
    expect(filesIn('W2 Callback route')).toEqual(['src/index.ts']);
  });

  it('says what no work item made, folding a generated file until asked, and keeps what was done to each file for the task', async () => {
    const {backend, taskId} = await openChanges();
    await option('Not from a work item').click();
    const lock = file('pnpm-lock.yaml');

    await expect
      .element(
        page.getByText(
          "Changes in TUK-1's combined folder that no work item made: your own edits, and what ran there, like installs.",
        ),
      )
      .toBeVisible();
    await expect
      .element(lock.getByText('Folded: 2 changed lines, a generated file'))
      .toBeVisible();
    await lock.getByRole('button', {name: 'Show the diff'}).click();
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();
    await file('README.md').getByRole('button', {name: 'README.md'}).click();
    await expect
      .element(file('README.md').getByRole('button', {name: 'README.md'}))
      .toHaveAttribute('aria-expanded', 'false');

    // Away and back, it is as it was left.
    await option('Whole task').click();
    await option('Not from a work item').click();
    await expect
      .element(file('README.md').getByRole('button', {name: 'README.md'}))
      .toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();
    expect(
      Object.keys(
        JSON.parse(localStorage.getItem('tukod.review')!).state.folds[taskId],
      ),
    ).toEqual(['loose:pnpm-lock.yaml', 'loose:README.md']);

    // Once the README changes again, it opens as a new one would.
    backend.setDiff(
      taskId,
      'task',
      WHOLE.replace('then sign in with Google.', 'then sign in.'),
    );
    const session = backend.addWorkItemSession(taskId, 1);
    backend.setStatus(session.id, 'idle');
    await expect
      .element(file('README.md').getByRole('button', {name: 'README.md'}))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();
  });

  it('writes review notes on a work item’s lines and sends them to it as one comment, each quoting its file and line', async () => {
    const {backend, taskId} = await openChanges(undefined, '?item=1');
    const client = file('src/google-client.ts');

    await userEvent.hover(client.getByText('refresh_token: token.refresh,'));
    await client
      .getByRole('button', {name: 'Add a review note on line 86'})
      .click();
    await userEvent.type(
      page.getByRole('textbox', {name: 'Review note'}),
      'Take the token from the store.',
    );
    await page.getByRole('button', {name: 'Save note'}).click();

    await expect
      .element(client.getByRole('article', {name: 'Review note'}))
      .toHaveTextContent(
        'Youreview note · draftEditDeleteTake the token from the store.',
      );
    await expect.element(client.getByLabelText('1 review note')).toBeVisible();
    await expect
      .poll(() => headOf('W1 Google OAuth client'))
      .toBe('W1Google OAuth clientTo do2 files · +5 −11 noteSend to W1');
    const send = right('W1 Google OAuth client').getByRole('button', {
      name: 'Send to W1',
    });

    await send.click();

    await expect
      .element(page.getByRole('article', {name: 'Review note'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.commentOnWorkItem')).toEqual([
      {
        taskId,
        number: 1,
        text: [
          "A review note on W1's changes.",
          '',
          'src/google-client.ts, line 86:',
          '>       refresh_token: token.refresh,',
          '',
          'Take the token from the store.',
        ].join('\n'),
      },
    ]);
    expect(send.elements()).toEqual([]);
    expect(headOf('W1 Google OAuth client')).toBe(
      'W1Google OAuth clientTo do2 files · +5 −1',
    );
  });

  it('keeps the notes, and says why, when they couldn’t be sent', async () => {
    const {backend} = await openChanges(undefined, '?item=1');
    backend.api.tasks.board.commentOnWorkItem = async () => {
      throw new Error('W1 is gone.');
    };
    const client = file('src/google-client.ts');
    await userEvent.hover(client.getByText('refresh_token: token.refresh,'));
    await client
      .getByRole('button', {name: 'Add a review note on line 86'})
      .click();
    await userEvent.type(
      page.getByRole('textbox', {name: 'Review note'}),
      'Keep this.',
    );
    await page.getByRole('button', {name: 'Save note'}).click();

    await page.getByRole('button', {name: 'Send to W1'}).click();

    await expect
      .element(right('W1 Google OAuth client').getByRole('alert'))
      .toHaveTextContent('W1 is gone.');
    await expect
      .element(page.getByRole('article', {name: 'Review note'}))
      .toBeVisible();
  });

  it('follows a working agent live, keeping the open diff’s scroll, until its turn ends', async () => {
    await page.viewport(1440, 300);
    let session = '';
    const {backend, taskId} = await openChanges(async (b, id) => {
      b.setDiff(id, 'task', WHOLE);
      b.setDiff(id, 1, W1);
      b.setDiff(id, 2, W2);
      session = b.addWorkItemSession(id, 1).id;
      b.setStatus(session, 'working');
    }, '?item=1');
    const w1 = right('W1 Google OAuth client');

    await expect
      .element(bar().getByText('updating as agents work'))
      .toBeVisible();
    await expect
      .element(
        option('W1 Google OAuth client').getByRole('img', {name: 'working'}),
      )
      .toBeVisible();
    await expect
      .element(
        w1.getByText('Build is working on W1. These are its changes so far.'),
      )
      .toBeVisible();
    // Once the files have slid into place,
    await expect
      .poll(
        () =>
          w1
            .element()
            .getAnimations({subtree: true})
            .filter(a => a instanceof CSSTransition).length,
      )
      .toBe(0);
    w1.element().scrollTop = 100;
    expect(w1.element().scrollTop).toBe(100);
    // What is in view now: a line of the diff, and where it shows in the pane.
    const seen = () =>
      w1
        .getByText('refresh_token: token.refresh,')
        .element()
        .getBoundingClientRect().top - w1.element().getBoundingClientRect().top;
    const before = seen();

    // It changes another file, then its turn ends.
    backend.setDiff(
      taskId,
      1,
      W1 +
        [
          'diff --git a/src/session.ts b/src/session.ts',
          'new file mode 100644',
          'index 0000000..aaaaaaa',
          '--- /dev/null',
          '+++ b/src/session.ts',
          '@@ -0,0 +1 @@',
          '+export const session = null;',
          '',
        ].join('\n'),
    );
    backend.setStatus(session, 'idle');

    await expect
      .poll(() => headOf('W1 Google OAuth client'))
      .toBe('W1Google OAuth clientTo do3 files · +6 −1');
    await expect.element(file('src/session.ts')).toBeInTheDocument();
    // The lines in view stay where they were, though the head above changed.
    // To the pixel the scroll moves by.
    await expect.poll(() => Math.abs(seen() - before)).toBeLessThan(0.5);
    await expect
      .element(bar().getByText('updating as agents work'))
      .not.toBeInTheDocument();
    expect(
      option('W1 Google OAuth client')
        .getByRole('img', {name: 'working'})
        .elements(),
    ).toEqual([]);
    expect(w1.getByText(/is working on W1/).elements()).toEqual([]);
  });

  it('says nothing changed yet, in the whole task and in a work item', async () => {
    const {history} = await openChanges(() => {});

    await expect
      .element(page.getByRole('heading', {name: 'No changes yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          "TUK-1's combined folder is still at dev @ 3f9c2a1, where it started. Changes show here as its work items run.",
        ),
      )
      .toBeVisible();
    expect(bar().element().textContent).toBe('Changes');
    expect(optionTexts()).toEqual([
      'Whole task+0−0',
      'W2Callback route—',
      'W1Google OAuth client—',
    ]);

    await option('W1 Google OAuth client').click();

    expect(itemOf(history)).toBe('1');
    await expect
      .element(page.getByRole('heading', {name: 'Nothing changed yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'W1 is in To do. Its changes show here while its agent works, and stay here once it finishes.',
        ),
      )
      .toBeVisible();
  });

  it('says the whole task is against the commit alone when the task has no branch it was made from', async () => {
    await openChanges((b, id) => {
      b.tasks.find(t => t.id === id)!.fromBranch = null;
      b.setDiff(id, 'task', WHOLE);
    });

    await expect
      .element(
        page.getByText(
          "TUK-1's combined folder, against 3f9c2a1, where it started",
        ),
      )
      .toBeVisible();
  });

  it('says only where the whole task started when there is nothing to diff', async () => {
    await openChanges((b, id) => {
      b.diffs.set(`task:${id}`, {
        patch: '',
        live: false,
        base: null,
        binaries: [],
      });
    });

    await expect
      .poll(() => headOf('Whole task'))
      .toContain("TUK-1's combined folder, against where it started");
    await expect
      .element(
        page.getByText(
          "TUK-1's combined folder is still where it started. Changes show here as its work items run.",
        ),
      )
      .toBeVisible();
  });

  it('says a binary file changed with its sizes, before and after, or a new one’s after', async () => {
    await openChanges((b, id) => {
      b.setDiff(id, 'task', BINARY, true, BINARIES);
      b.setDiff(id, 1, BINARY, true, BINARIES);
    }, '?item=1');

    await expect
      .element(file('public/logo.png').getByText('Binary file changed'))
      .toBeVisible();
    await expect
      .element(file('public/logo.png').getByText('18.2 KB → 21.7 KB'))
      .toBeVisible();
    await expect
      .element(file('public/icon.png').getByText('New · 812 B'))
      .toBeVisible();

    await option('Whole task').click();

    await expect
      .element(file('public/logo.png').getByText('18.2 KB → 21.7 KB'))
      .toBeVisible();
    await expect
      .element(file('public/icon.png').getByText('New · 812 B'))
      .toBeVisible();
  });

  it('says the task has no such work item when the link names one it hasn’t', async () => {
    await openChanges(undefined, '?item=9');

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W9'}))
      .toBeVisible();
    expect(
      page
        .getByRole('option')
        .elements()
        .filter(o => o.getAttribute('aria-selected') === 'true'),
    ).toEqual([]);
  });

  it('says the task is gone', async () => {
    await renderComponent(async b => {
      const {projectId} = withProject(b, 'tukod');
      return {
        ui: <Routed projectId={projectId} taskId="gone" />,
        route: '/projects/$projectId/tasks/$taskId/changes',
        path: `/projects/${projectId}/tasks/gone/changes`,
      };
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
  });

  it('takes no review notes on a cancelled task’s work items', async () => {
    await openChanges(async (b, id) => {
      b.setDiff(id, 'task', WHOLE);
      b.setDiff(id, 1, W1);
      await b.api.tasks.cancelTask({id});
    }, '?item=1');

    await expect.element(file('src/google-client.ts')).toBeVisible();
    expect(
      page.getByRole('button', {name: /Add a review note/}).elements(),
    ).toEqual([]);
  });

  it('takes no review notes on an approved task’s work items, whose folders are gone', async () => {
    await openChanges(async (b, id) => {
      b.setDiff(id, 'task', WHOLE, false);
      b.setDiff(id, 1, W1, false);
      await b.api.tasks.approveTask({id});
    }, '?item=1');

    await expect.element(file('src/google-client.ts')).toBeVisible();
    expect(
      page.getByRole('button', {name: /Add a review note/}).elements(),
    ).toEqual([]);
  });
});
