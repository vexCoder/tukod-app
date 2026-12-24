import {useSearch} from '@tanstack/react-router';
import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {TaskDiff} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {useAsks} from '@/stores/asks';
import {renderComponent} from '@/testing/render-component';
import {commentOn} from '../../testing/notes';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {ChangesScreen} from './ChangesScreen';
import {useReview} from './review-store';

const initialReview = useReview.getState();

beforeEach(async () => {
  useReview.setState(initialReview, true);
  await page.viewport(1440, 900);
});

/**
 * All TUK-1 changed, in git's order: the README, edited by hand while no
 * work item was active; an install's lockfile and an export, W2's; a new
 * callback, W1's; and the client, W1's but for its last line, which W2
 * changed after it.
 */
const PATCH = [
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

/** Which work items changed which lines of it, both ends of a run included. */
const FILES: TaskDiff['files'] = [
  {path: 'README.md', owners: [], added: [], deleted: []},
  {
    path: 'pnpm-lock.yaml',
    owners: [2],
    added: [{from: 11, to: 12, owners: [2]}],
    deleted: [],
  },
  {
    path: 'src/auth/callback.ts',
    owners: [1],
    added: [{from: 1, to: 3, owners: [1]}],
    deleted: [],
  },
  {
    path: 'src/google-client.ts',
    owners: [1, 2],
    added: [
      {from: 85, to: 85, owners: [1]},
      {from: 86, to: 86, owners: [1, 2]},
    ],
    deleted: [{from: 85, to: 85, owners: [1]}],
  },
  {
    path: 'src/index.ts',
    owners: [2],
    added: [{from: 2, to: 2, owners: [2]}],
    deleted: [],
  },
];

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

const withDiff = (b: FakeBackend, {taskId}: Seeded) =>
  b.setDiff(taskId, PATCH, {files: FILES});

/**
 * TUK-1, Google auth, in Review with its W1 Google OAuth client and W2
 * Callback route done, once `more` has set it up; open on its Changes at
 * `query`.
 */
async function openChanges(
  more: (b: FakeBackend, seeded: Seeded) => Promise<void> | void = withDiff,
  query = '',
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client', {status: 'done'});
    await addItem(b, seeded, 'Callback route', {status: 'done'});
    b.changeTask(seeded.taskId, {columnId: seeded.column.review});
    await more(b, seeded);
    const {projectId, taskId} = seeded;
    return {
      ui: <Routed projectId={projectId} taskId={taskId} />,
      route: '/projects/$projectId/tasks/$taskId/changes',
      path: `/projects/${projectId}/tasks/${taskId}/changes${query}`,
    };
  });
  await expect.element(row('All changes')).toBeVisible();
  return {...mounted, ...seeded};
}

const W1 = 'W1 Google OAuth client';
const W2 = 'W2 Callback route';
const bar = () => page.getByRole('banner', {name: 'Window bar'});
const list = () => page.getByRole('navigation', {name: 'Changes'});
const row = (name: string) => list().getByRole('button', {name, exact: true});
const right = (name: string) => page.getByRole('region', {name, exact: true});
const file = (path: string) => page.getByRole('region', {name: path});
const form = () => page.getByRole('form', {name: 'Request changes'});
const requestChanges = (side: string) =>
  right(side)
    .getByRole('button', {name: /^Request changes(, \d+)?$/})
    .first();
/** What the right side's head says now. */
const headOf = (side: string) =>
  right(side).element().querySelector('header')?.textContent;
const filesIn = (side: string) =>
  Array.from(right(side).element().querySelectorAll('section[aria-label]'), s =>
    s.getAttribute('aria-label'),
  );
/** The list's rows in order, each as it reads. */
const rows = () =>
  list()
    .getByRole('button')
    .elements()
    .map(r => r.textContent);
const pickedRows = () =>
  list()
    .getByRole('button')
    .elements()
    .filter(r => r.getAttribute('aria-current') === 'true')
    .map(r => r.getAttribute('aria-label'));
/** A file's changed lines: each one's number, whose it is, and whether it is faded. */
const changed = (path: string) =>
  Array.from(
    file(path)
      .element()
      .querySelectorAll('[data-kind="add"], [data-kind="remove"]'),
    line => [
      `${line.getAttribute('data-kind')} ${line.querySelector('[data-line-number]')?.textContent}`,
      line.getAttribute('title'),
      line.hasAttribute('data-faded') ? 'faded' : 'full',
    ],
  );
/** The colours of the bar at a changed line's start, left to right. */
const barOf = (path: string, text: string) => {
  const line = file(path)
    .getByText(text, {exact: false})
    .element()
    .closest('[data-kind]')!;
  const tint = line.querySelector('[data-tint]');
  return (
    tint && getComputedStyle(tint).backgroundImage.match(/rgba?\([^)]*\)/g)
  );
};
/** A column colour as the page draws it. */
const hue = (color: string) => {
  const swatch = document.createElement('span');
  swatch.style.color = `var(--color-hue-${color})`;
  document.body.append(swatch);
  const drawn = getComputedStyle(swatch).color;
  swatch.remove();
  return drawn;
};
const itemOf = (history: {location: {search: string}}) =>
  new URLSearchParams(history.location.search).get('item');
const requests = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.board.requestChanges');

/** Writes a comment under the line of `path` that says `text`, its `line`th. */
async function note(path: string, text: string, line: number, words: string) {
  await userEvent.hover(file(path).getByText(text));
  await file(path)
    .getByRole('button', {name: `Comment on line ${line}`})
    .last()
    .click();
  await userEvent.type(page.getByRole('textbox', {name: 'Comment'}), words);
  await page.getByRole('button', {name: 'Save comment'}).click();
  await expect
    .element(page.getByRole('textbox', {name: 'Comment'}))
    .not.toBeInTheDocument();
}

describe('ChangesScreen', () => {
  it('opens on All changes, first in the list, over the work items with their files under them', async () => {
    await openChanges();

    await expect
      .poll(() => bar().element().textContent)
      .toBe('TUK-1Changes5 files · +9 −2');
    expect(rows()).toEqual([
      'All changes+9−2',
      'W1Google OAuth client+5−1',
      'callback.tssrc/auth/+3−0',
      'google-client.tssrc/+2−1',
      // The line both changed counts for both.
      'W2Callback route+4−0',
      'pnpm-lock.yaml+2−0',
      'google-client.tssrc/+1−0',
      'index.tssrc/+1−0',
    ]);
    expect(pickedRows()).toEqual(['All changes']);
    expect(headOf('All changes')).toBe(
      "All changesTUK-1's folder, against dev @ 3f9c2a1, where it startedRequest changes",
    );
    expect(filesIn('All changes')).toEqual([
      'README.md',
      'pnpm-lock.yaml',
      'src/auth/callback.ts',
      'src/google-client.ts',
      'src/index.ts',
    ]);
  });

  it('tints each changed line, added or deleted, by the work items that changed it, and a hand edit by none', async () => {
    await openChanges();

    expect(changed('src/auth/callback.ts')).toEqual([
      ['add 1', 'W1', 'full'],
      ['add 2', 'W1', 'full'],
      ['add 3', 'W1', 'full'],
    ]);
    expect(changed('src/google-client.ts')).toEqual([
      ['remove 85', 'W1', 'full'],
      ['add 85', 'W1', 'full'],
      ['add 86', 'W1, W2', 'full'],
    ]);
    expect(changed('src/index.ts')).toEqual([['add 2', 'W2', 'full']]);
    expect(changed('README.md')).toEqual([
      ['remove 3', null, 'full'],
      ['add 3', null, 'full'],
    ]);
  });

  it('gives each work item its own colour, both to a line two changed, none of them red or green', async () => {
    await openChanges();
    const [blue, pink] = [hue('blue'), hue('pink')];

    expect(barOf('src/auth/callback.ts', 'return null;')).toEqual([blue, blue]);
    expect(barOf('src/index.ts', 'export {callback} from')).toEqual([
      pink,
      pink,
    ]);
    expect(
      barOf('src/google-client.ts', 'refresh_token: token.refresh,'),
    ).toEqual([blue, blue, pink, pink]);
    expect(barOf('README.md', 'then sign in with Google.')).toBeNull();
  });

  it('draws every diff in the font picked by its Aa button, kept apart from other code’s until given up', async () => {
    const {backend} = await openChanges();
    const root = document.documentElement;
    const size = () =>
      getComputedStyle(
        file('src/index.ts').element().querySelector('[data-kind]')!,
      ).fontSize;
    expect(size()).toBe('14px');

    await page.getByRole('button', {name: 'Code font'}).click();
    await page.getByRole('button', {name: 'Larger'}).click();

    await expect.poll(size).toBe('15px');
    expect(root.style.getPropertyValue('--code-size')).toBe('14px');
    expect(backend.settings).toMatchObject({
      codeFont: null,
      diffFont: {family: 'Iosevka', size: 15, weight: 'medium'},
    });

    await page.getByRole('button', {name: 'Use default'}).click();

    await expect.poll(size).toBe('14px');
    expect(backend.settings.diffFont).toBeNull();
  });

  it('says why when the font can’t be saved, and goes back to the one that is', async () => {
    const {backend} = await openChanges();
    backend.api.settings.updateLook = async () => {
      throw new Error('The settings file is locked.');
    };

    await page.getByRole('button', {name: 'Code font'}).click();
    await page.getByRole('button', {name: 'Larger'}).click();

    await expect
      .element(right('All changes').getByRole('alert'))
      .toHaveTextContent('The settings file is locked.');
    await expect
      .element(page.getByRole('group', {name: 'Size'}))
      .toHaveTextContent('14');
  });

  it('colours each line as its whole file reads', async () => {
    await openChanges((b, seeded) => {
      withDiff(b, seeded);
      b.blobs.set(
        '5555555',
        [
          "export {GoogleClient} from './google-client';",
          "export {callback} from './auth/callback';",
          "export {start} from './start';",
        ].join('\n'),
      );
    });

    const roles = () =>
      [
        ...file('src/index.ts')
          .element()
          .querySelectorAll('[data-kind="add"] [data-role]'),
      ].map(s => `${s.getAttribute('data-role')}:${s.textContent}`);
    await expect
      .poll(roles)
      .toEqual(['key:export', 'key:from', "string:'./auth/callback'"]);
  });

  it('shows only a picked work item’s files, its lines in full colour and the rest faded', async () => {
    const {history} = await openChanges();

    await row(W2).click();

    await expect.element(right(W2)).toBeVisible();
    expect(itemOf(history)).toBe('2');
    expect(pickedRows()).toEqual([W2]);
    // Its own lines only: two in the lockfile, one in each of the others.
    await expect
      .poll(() => headOf(W2))
      .toBe('W2Callback route3 files · +4 −0Request changes');
    expect(filesIn(W2)).toEqual([
      'pnpm-lock.yaml',
      'src/google-client.ts',
      'src/index.ts',
    ]);
    expect(changed('src/google-client.ts')).toEqual([
      ['remove 85', null, 'faded'],
      ['add 85', null, 'faded'],
      ['add 86', 'W1, W2', 'full'],
    ]);
    expect(changed('src/index.ts')).toEqual([['add 2', 'W2', 'full']]);

    await row('All changes').click();

    await expect.element(right('All changes')).toBeVisible();
    expect(itemOf(history)).toBeNull();
    expect(filesIn('All changes')).toHaveLength(5);
    expect(changed('src/google-client.ts').map(l => l[2])).toEqual([
      'full',
      'full',
      'full',
    ]);
  });

  it('opens on the work item the link picks', async () => {
    await openChanges(undefined, '?item=1');

    await expect.element(right(W1)).toBeVisible();
    expect(pickedRows()).toEqual([W1]);
    expect(filesIn(W1)).toEqual([
      'src/auth/callback.ts',
      'src/google-client.ts',
    ]);
  });

  it('moves through the list with ↑ and ↓, the pick in the link following', async () => {
    const {history} = await openChanges();
    await row('All changes').click();

    await userEvent.keyboard('{ArrowDown}');
    await expect.element(right(W1)).toBeVisible();
    expect(itemOf(history)).toBe('1');
    await userEvent.keyboard('{ArrowDown}');
    await expect.element(right(W2)).toBeVisible();
    expect(itemOf(history)).toBe('2');
    await userEvent.keyboard('{ArrowUp}{ArrowUp}');

    await expect.element(right('All changes')).toBeVisible();
    expect(itemOf(history)).toBeNull();
  });

  it('picks a work item from one of its files in the list, at that file', async () => {
    // Too short a pane for the file to be in view without scrolling to it.
    await page.viewport(1440, 210);
    const {history} = await openChanges();

    await list()
      .getByRole('button', {name: 'src/google-client.ts in W1'})
      .click();

    await expect.element(right(W1)).toBeVisible();
    expect(itemOf(history)).toBe('1');
    const top = (element: Element) => element.getBoundingClientRect().top;
    await expect
      .poll(() =>
        Math.abs(
          top(file('src/google-client.ts').element()) -
            top(right(W1).element()),
        ),
      )
      .toBeLessThan(1);
  });

  it('names the work items each file’s changes come from in All changes, and picks one', async () => {
    const {history} = await openChanges();
    const owners = (path: string) =>
      file(path)
        .getByRole('button', {name: /^W\d$/})
        .elements()
        .map(b => b.textContent);

    expect(owners('README.md')).toEqual([]);
    expect(owners('src/google-client.ts')).toEqual(['W1', 'W2']);
    await file('src/index.ts').getByRole('button', {name: 'W2'}).click();

    await expect.element(right(W2)).toBeVisible();
    expect(itemOf(history)).toBe('2');
    expect(owners('src/google-client.ts')).toEqual([]);
  });

  it('shows nothing of the list or the counts until the diff has come', async () => {
    let answer!: () => void;
    const held = new Promise<void>(resolve => (answer = resolve));
    await renderComponent(async b => {
      const seeded = await seedTask(b);
      await addItem(b, seeded, 'Google OAuth client');
      withDiff(b, seeded);
      const {taskDiff} = b.api.tasks;
      b.api.tasks.taskDiff = async input => {
        await held;
        return taskDiff(input);
      };
      return {
        ui: <Routed projectId={seeded.projectId} taskId={seeded.taskId} />,
        route: '/projects/$projectId/tasks/$taskId/changes',
        path: `/projects/${seeded.projectId}/tasks/${seeded.taskId}/changes`,
      };
    });
    await expect.element(right('All changes')).toBeInTheDocument();
    expect(list().elements()).toEqual([]);
    expect(right('All changes').element().textContent).toBe('');

    answer();

    await expect.element(row('All changes')).toBeVisible();
    expect(rows()[0]).toBe('All changes+9−2');
  });

  it('folds a generated file until asked, and keeps what was done to each file, apart for each pick', async () => {
    const {backend, taskId} = await openChanges();
    const lock = file('pnpm-lock.yaml');
    const index = () =>
      file('src/index.ts').getByRole('button', {name: 'src/index.ts'});

    await expect
      .element(lock.getByText('Folded: 2 changed lines, a generated file'))
      .toBeVisible();
    await lock.getByRole('button', {name: 'Show the diff'}).click();
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();
    await index().click();
    await expect.element(index()).toHaveAttribute('aria-expanded', 'false');

    // In W2 they are as they first show; back in All changes, as left.
    await row(W2).click();
    await expect.element(right(W2)).toBeVisible();
    await expect.element(index()).toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(lock.getByRole('button', {name: 'Show the diff'}))
      .toBeVisible();
    await row('All changes').click();
    await expect.element(right('All changes')).toBeVisible();
    await expect.element(index()).toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();

    // Once it changes again, it opens as a new one would; the lockfile stays.
    backend.setDiff(
      taskId,
      PATCH.replace('{callback} from', '{callback as signIn} from'),
      {files: FILES},
    );
    backend.changeTask(taskId, {title: 'Google sign-in'});

    await expect.element(index()).toHaveAttribute('aria-expanded', 'true');
    await expect
      .element(lock.getByText('/google-auth-library@9.0.0:'))
      .toBeVisible();
  });

  it('puts a work item back to do from a comment on its line, kept until work starts: the task stays where it is, and no agent is told', async () => {
    const {backend, taskId} = await openChanges();
    const {columnId} = backend.tasks[0]!;

    await note(
      'src/auth/callback.ts',
      'return null;',
      2,
      'Set the session here.',
    );
    await expect
      .element(file('src/auth/callback.ts').getByLabelText('1 comment'))
      .toBeVisible();
    expect(headOf('All changes')).toContain('Request changes, 1');
    await requestChanges('All changes').click();
    await expect
      .element(form().getByText('Kept until work starts.'))
      .toBeVisible();
    await form()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect.element(form()).not.toBeInTheDocument();
    expect(requests(backend)).toEqual([
      {
        taskId,
        items: [
          {
            number: 1,
            text: 'C1: Set the session here.\n\nsrc/auth/callback.ts, line 2:\n```diff\n+  return null;\n```',
          },
        ],
        comments: [1],
      },
    ]);
    // It stays under its line, and isn't sent again.
    await expect
      .element(page.getByRole('article', {name: 'Comment C1'}))
      .toHaveTextContent(
        'C1 · Line 2 · changes requestedEditDeleteSet the session here.',
      );
    expect(headOf('All changes')).toMatch(/Request changes$/);
    expect(backend.tasks[0]!.columnId).toBe(columnId);
    expect(backend.workItems.map(i => [i.number, i.status])).toEqual([
      [1, 'todo'],
      [2, 'done'],
    ]);
    expect(
      backend.events
        .filter(e => e.type === 'prompt')
        .map(e => (e.data as {text: string}).text),
    ).toEqual([]);
  });

  it('asks the last work item that changed a line, or the picked one if it did too', async () => {
    const {backend} = await openChanges((b, seeded) => {
      withDiff(b, seeded);
      b.workflowSent(seeded.taskId, null, 'Do the work items of TUK-1.');
    });
    const path = 'src/google-client.ts';
    const line = 'refresh_token: token.refresh,';

    await note(path, line, 86, 'From all.');
    await row(W1).click();
    await expect.element(right(W1)).toBeVisible();
    await note(path, line, 86, 'From W1.');
    await requestChanges(W1).click();
    await expect
      .element(
        form().getByText(
          'Sends 2 comments to Build. W1 and W2 are done again.',
        ),
      )
      .toBeVisible();
    await form()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect.poll(() => requests(backend)).toHaveLength(1);
    expect(requests(backend)[0]).toMatchObject({
      items: [
        {number: 1, text: expect.stringMatching(/^C2: From W1\./)},
        {number: 2, text: expect.stringMatching(/^C1: From all\./)},
      ],
    });
  });

  it('asks for changes from words about the whole task, without a comment', async () => {
    const {backend, taskId} = await openChanges();

    await requestChanges('All changes').click();
    await form().getByLabelText('What should change').fill('Add sign-out');
    await expect
      .element(form().getByText('Kept until work starts.'))
      .toBeVisible();
    await form()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect.element(row('W3 Add sign-out')).toBeVisible();
    expect(requests(backend)).toEqual([{taskId, text: 'Add sign-out'}]);
    expect(rows().at(-1)).toBe('W3Add sign-out—');
    await expect.element(form()).not.toBeInTheDocument();
  });

  it('asks the picked work item from words written while it is picked', async () => {
    const {backend, taskId} = await openChanges(undefined, '?item=2');

    await requestChanges(W2).click();
    await form()
      .getByLabelText('What W2 should change')
      .fill('Check the state');
    await form()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect
      .poll(() => requests(backend))
      .toEqual([{taskId, items: [{number: 2, text: 'Check the state'}]}]);
  });

  it('keeps the comments, and says why, when they couldn’t be sent', async () => {
    const {backend} = await openChanges();
    backend.api.tasks.board.requestChanges = async () => {
      throw new Error('The board is busy.');
    };
    await note('src/auth/callback.ts', 'return null;', 2, 'Keep this.');

    await requestChanges('All changes').click();
    await form()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect
      .element(form().getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    await expect
      .element(page.getByRole('article', {name: /^Comment C/}))
      .toBeVisible();
  });

  it('shows the comment asked for, its file opened', async () => {
    const path = 'src/auth/callback.ts';
    const {taskId} = await openChanges((b, seeded) => {
      withDiff(b, seeded);
      b.codeComments.push(
        commentOn(1, path, 2, {taskId: seeded.taskId, text: 'Why null?'}),
      );
    });
    const comment = page.getByRole('article', {name: 'Comment C1'});
    await file(path).getByRole('button', {name: path}).click();
    await expect.element(comment).not.toBeInTheDocument();

    useAsks
      .getState()
      .ask({what: 'show-comment', of: taskId, id: 'C1', text: 'C1'});

    await expect.element(comment).toBeInViewport();
    await expect
      .poll(() =>
        [...(CSS.highlights.get('search') ?? [])].map(range =>
          (range as Range).toString(),
        ),
      )
      .toEqual(['C1']);
  });

  it('keeps comments on files no longer in the diff after the others, to read and delete', async () => {
    const {backend} = await openChanges((b, seeded) => {
      withDiff(b, seeded);
      b.codeComments.push(
        commentOn(1, 'src/old.ts', 4, {
          taskId: seeded.taskId,
          text: 'Still needed?',
        }),
      );
    });
    const gone = right('Comments on files no longer in the diff');

    await expect
      .element(gone)
      .toHaveTextContent(
        'C1 · src/old.ts, line 4, no longer in the diffDeleteStill needed?',
      );
    await gone.getByRole('button', {name: 'Delete'}).click();

    await expect.element(gone).not.toBeInTheDocument();
    expect(backend.codeComments).toEqual([]);
  });

  it('closes the asking on Cancel and on another pick, keeping the comments', async () => {
    const {backend} = await openChanges();
    await note('src/auth/callback.ts', 'return null;', 2, 'Keep this.');

    await requestChanges('All changes').click();
    await form().getByRole('button', {name: 'Cancel'}).click();
    await expect.element(form()).not.toBeInTheDocument();
    await requestChanges('All changes').click();
    await expect.element(form()).toBeVisible();
    await row(W1).click();

    await expect.element(right(W1)).toBeVisible();
    expect(form().elements()).toEqual([]);
    await expect
      .element(page.getByRole('article', {name: /^Comment C/}))
      .toBeVisible();
    expect(requests(backend)).toEqual([]);
  });

  it('follows a working agent live, keeping the open diff’s scroll, until its turn ends', async () => {
    await page.viewport(1440, 300);
    let session = '';
    const {backend, taskId} = await openChanges(async (b, seeded) => {
      withDiff(b, seeded);
      b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
      session = b.startItem(seeded.taskId, 1).id;
      b.setStatus(session, 'working');
    }, '?item=1');
    const w1 = right(W1);
    const working = () => row(W1).getByRole('img', {name: 'working'});

    await expect
      .element(bar().getByText('updating as agents work'))
      .toBeVisible();
    await expect.element(working()).toBeInTheDocument();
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
      PATCH +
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
      {
        files: [
          ...FILES,
          {
            path: 'src/session.ts',
            owners: [1],
            added: [{from: 1, to: 1, owners: [1]}],
            deleted: [],
          },
        ],
      },
    );
    backend.setStatus(session, 'idle');

    await expect
      .poll(() => headOf(W1))
      .toBe('W1Google OAuth client3 files · +6 −1Request changes');
    await expect.element(file('src/session.ts')).toBeInTheDocument();
    // The lines in view stay where they were, though the head above changed.
    // To the pixel the scroll moves by.
    await expect.poll(() => Math.abs(seen() - before)).toBeLessThan(0.5);
    await expect
      .element(bar().getByText('updating as agents work'))
      .not.toBeInTheDocument();
    expect(working().elements()).toEqual([]);
    expect(w1.getByText(/is working on W1/).elements()).toEqual([]);
  });

  it('marks only the active work item as worked on', async () => {
    await openChanges((b, seeded) => {
      withDiff(b, seeded);
      b.setStatus(b.startItem(seeded.taskId, 2).id, 'working');
    }, '?item=1');

    await expect
      .element(row(W2).getByRole('img', {name: 'working'}))
      .toBeInTheDocument();
    expect(row(W1).getByRole('img', {name: 'working'}).elements()).toEqual([]);
    expect(
      right(W1)
        .getByText(/is working on/)
        .elements(),
    ).toEqual([]);
  });

  it('says nothing changed yet, in all changes and in a work item, with nothing to ask for', async () => {
    const {history} = await openChanges(() => {});

    await expect
      .element(page.getByRole('heading', {name: 'No changes yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          "TUK-1's folder is still at dev @ 3f9c2a1, where it started. Changes show here as its work items are done.",
        ),
      )
      .toBeVisible();
    expect(bar().element().textContent).toBe('TUK-1Changes');
    expect(rows()).toEqual([
      'All changes+0−0',
      'W1Google OAuth client—',
      'W2Callback route—',
    ]);
    expect(
      page.getByRole('button', {name: 'Request changes'}).elements(),
    ).toEqual([]);

    await row(W1).click();

    expect(itemOf(history)).toBe('1');
    await expect
      .element(page.getByRole('heading', {name: 'Nothing changed yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('What changes while W1 is being done shows here.'),
      )
      .toBeVisible();
  });

  it('says it is against the commit alone when the task has no branch it was made from', async () => {
    await openChanges((b, seeded) => {
      b.changeTask(seeded.taskId, {fromBranch: null});
      withDiff(b, seeded);
    });

    await expect
      .element(
        page.getByText("TUK-1's folder, against 3f9c2a1, where it started"),
      )
      .toBeVisible();
  });

  it('says only where it started when there is nothing to diff', async () => {
    await openChanges((b, {taskId}) => {
      b.diffs.set(taskId, {
        patch: '',
        live: false,
        base: null,
        binaries: [],
        files: [],
      });
    });

    await expect
      .poll(() => headOf('All changes'))
      .toBe("All changesTUK-1's folder, against where it started");
    await expect
      .element(
        page.getByText(
          "Changes show here once TUK-1's work items are being done.",
        ),
      )
      .toBeVisible();
  });

  it('says why the diff couldn’t be read', async () => {
    await openChanges(b => {
      b.api.tasks.taskDiff = async () => {
        throw new Error('git is not there.');
      };
    });

    await expect
      .element(right('All changes').getByRole('alert'))
      .toHaveTextContent('git is not there.');
  });

  it('says a binary file changed with its sizes, before and after, or a new one’s after', async () => {
    await openChanges((b, {taskId}) =>
      b.setDiff(taskId, BINARY, {
        binaries: [
          {path: 'public/icon.png', before: null, after: 812},
          {path: 'public/logo.png', before: 18_637, after: 22_221},
        ],
        files: [
          {path: 'public/icon.png', owners: [1], added: [], deleted: []},
          {path: 'public/logo.png', owners: [2], added: [], deleted: []},
        ],
      }),
    );

    await expect
      .element(file('public/logo.png').getByText('Binary file changed'))
      .toBeVisible();
    await expect
      .element(file('public/logo.png').getByText('18.2 KB → 21.7 KB'))
      .toBeVisible();
    await expect
      .element(file('public/icon.png').getByText('New · 812 B'))
      .toBeVisible();

    await row(W1).click();

    await expect.element(right(W1)).toBeVisible();
    expect(filesIn(W1)).toEqual(['public/icon.png']);
  });

  it('says the task has no such work item when the link names one it hasn’t', async () => {
    await openChanges(undefined, '?item=9');

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W9'}))
      .toBeVisible();
    expect(pickedRows()).toEqual([]);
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

  it('goes back to the task', async () => {
    const {history, projectId, taskId} = await openChanges();

    await page.getByRole('link', {name: 'Back to TUK-1'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
  });

  it.each([
    [
      'Cancelled',
      (b: FakeBackend, taskId: string) => b.api.tasks.cancelTask({id: taskId}),
    ],
    ['Archived', async (b: FakeBackend, taskId: string) => b.archive(taskId)],
  ])(
    'takes no comments and asks for nothing under a task’s %s banner, its changes still there',
    async (banner, close) => {
      await openChanges(async (b, seeded) => {
        withDiff(b, seeded);
        await close(b, seeded.taskId);
      });

      await expect
        .element(page.getByRole('region', {name: banner}))
        .toBeVisible();
      expect(filesIn('All changes')).toHaveLength(5);
      expect(
        page.getByRole('button', {name: /^Comment on line/}).elements(),
      ).toEqual([]);
      expect(
        page.getByRole('button', {name: 'Request changes'}).elements(),
      ).toEqual([]);
    },
  );
});
