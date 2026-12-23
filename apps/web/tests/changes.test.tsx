import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, callsTo, seedTask} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

// The window as the design draws it.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const PATCH = `diff --git a/src/client.ts b/src/client.ts
new file mode 100644
index 0000000..2222222
--- /dev/null
+++ b/src/client.ts
@@ -0,0 +1,2 @@
+export const TIMEOUT = 30;
+export const swap = () => TIMEOUT;
diff --git a/src/route.ts b/src/route.ts
--- a/src/route.ts
+++ b/src/route.ts
@@ -1,1 +1,1 @@
-export const route = null;
+export const route = '/callback';
`;

/**
 * TUK-1, Google auth, whose W1 changed `client.ts` and is done, and whose
 * W2 changed `route.ts` and is being done; opened at the page `at` gives.
 */
async function openTask(
  at: (page: string) => string,
  more?: (b: FakeBackend, taskId: string) => unknown,
) {
  let taskId = '';
  let taskPage = '';
  const app = await renderAppAfter(async b => {
    const seeded = await seedTask(b);
    ({taskId} = seeded);
    await addItem(b, seeded, 'Google OAuth client', {status: 'done'});
    await addItem(b, seeded, 'Callback route');
    await b.api.tasks.board.moveTask({taskId, to: 'In progress'});
    b.startItem(taskId, 2);
    b.setDiff(taskId, PATCH, {
      files: [
        {
          path: 'src/client.ts',
          owners: [1],
          added: [{from: 1, to: 2, owners: [1]}],
          deleted: [],
        },
        {
          path: 'src/route.ts',
          owners: [2],
          added: [{from: 1, to: 1, owners: [2]}],
          deleted: [{from: 1, to: 1, owners: [2]}],
        },
      ],
    });
    await more?.(b, taskId);
    taskPage = `/projects/${seeded.projectId}/tasks/${taskId}`;
    return at(taskPage);
  });
  return {...app, taskId, taskPage};
}

const sidebar = () => page.getByRole('navigation', {name: 'tukod pages'});
const list = () => page.getByRole('navigation', {name: 'Changes', exact: true});
const file = (path: string) => page.getByRole('region', {name: path});
const request = () => page.getByRole('form', {name: 'Request changes'});
const ask = () =>
  page.getByRole('main').getByRole('button', {name: /^Request changes/});

describe('a task’s Changes', () => {
  it('opens from the sidebar, which counts its files, on everything the task changed', async () => {
    const {history, taskPage} = await openTask(at => at);

    await sidebar().getByRole('link', {name: 'Changes, 2'}).click();

    await expect
      .element(
        page.getByText(
          "TUK-1's folder, against dev @ 3f9c2a1, where it started",
        ),
      )
      .toBeVisible();
    await expect.element(file('src/client.ts')).toBeVisible();
    await expect.element(file('src/route.ts')).toBeVisible();
    expect(history.location.pathname).toBe(`${taskPage}/changes`);
  });

  it('opens on a work item’s own changes from its link', async () => {
    await openTask(at => `${at}/changes?item=2`);

    await expect
      .element(page.getByRole('region', {name: 'W2 Callback route'}))
      .toBeVisible();
    await expect
      .element(list().getByRole('button', {name: 'W2 Callback route'}))
      .toHaveAttribute('aria-current', 'true');
    await expect.element(file('src/route.ts')).toBeVisible();
    expect(file('src/client.ts').elements()).toEqual([]);
  });

  it('draws code in the saved font, and diffs in their own over it, coloured as their files read', async () => {
    await openTask(
      at => `${at}/changes`,
      b => {
        b.settings.codeFont = {
          family: 'JetBrains Mono',
          size: 16,
          weight: 'bold',
        };
        b.settings.diffFont = {family: 'Iosevka', size: 12, weight: 'regular'};
        b.blobs.set(
          '2222222',
          'export const TIMEOUT = 30;\nexport const swap = () => TIMEOUT;\n',
        );
      },
    );
    const line = () =>
      file('src/client.ts').element().querySelector('[data-kind="add"]')!;
    const font = () => {
      const {fontFamily, fontSize, fontWeight} = getComputedStyle(line());
      return [fontFamily.split(',')[0], fontSize, fontWeight];
    };

    await expect.poll(font).toEqual(['Iosevka', '12px', '400']);
    await expect
      .poll(() => line().querySelectorAll('[data-role]').length)
      .toBeGreaterThan(0);
    await page.getByRole('button', {name: 'Code font'}).click();
    await page.getByRole('button', {name: 'Use default'}).click();

    await expect.poll(font).toEqual(['"JetBrains Mono"', '16px', '700']);
  });

  it('shows more of a file’s own lines around its changes, which stay while an agent changes it further', async () => {
    const line = (n: number) => `export const line${n} = ${n};`;
    const before = Array.from({length: 60}, (_, i) => line(i + 1));
    /** `long.ts` with these lines changed, one hunk each. */
    const change = (blob: string, ...numbers: number[]) => {
      const text = before.map((l, i) =>
        numbers.includes(i + 1) ? `${l} // new` : l,
      );
      const patch = [
        'diff --git a/src/long.ts b/src/long.ts',
        `index 1111111..${blob} 100644`,
        '--- a/src/long.ts',
        '+++ b/src/long.ts',
        ...numbers.flatMap(n => [
          `@@ -${n - 1},3 +${n - 1},3 @@`,
          ` ${line(n - 1)}`,
          `-${line(n)}`,
          `+${line(n)} // new`,
          ` ${line(n + 1)}`,
        ]),
        '',
      ].join('\n');
      return {text: text.join('\n'), patch};
    };
    const first = change('2222222', 30);
    const {backend, taskId} = await openTask(
      at => `${at}/changes`,
      (b, id) => {
        b.blobs.set('1111111', before.join('\n')).set('2222222', first.text);
        b.setDiff(id, first.patch);
      },
    );
    const long = file('src/long.ts');
    const shown = () =>
      Array.from(
        long.element().querySelectorAll('[data-line-number]'),
        n => n.textContent,
      );
    const run = (from: number, to: number) =>
      Array.from({length: to - from + 1}, (_, i) => `${from + i}`);

    await long.getByRole('button', {name: 'Show more lines above'}).click();
    await expect.poll(shown).toEqual([...run(9, 30), '30', '31']);
    await long.getByRole('button', {name: 'Show more lines below'}).click();
    await expect.poll(shown).toEqual([...run(9, 30), '30', ...run(31, 51)]);

    // Read once for its colours, and the same for these.
    expect(
      callsTo(backend, 'tasks.fileText').filter(
        c => (c as {blob: string}).blob === '2222222',
      ),
    ).toHaveLength(1);
    const second = change('3333333', 30, 55);
    backend.blobs.set('3333333', second.text);
    backend.setDiff(taskId, second.patch);
    backend.finishItem(taskId, 2);

    // Lines 52 and 53 are all that is left between the two.
    await expect
      .poll(shown)
      .toEqual([...run(9, 30), '30', ...run(31, 51), '54', '55', '55', '56']);
    await long.getByRole('button', {name: 'Show more lines between'}).click();
    await expect
      .poll(shown)
      .toEqual([...run(9, 30), '30', ...run(31, 55), '55', '56']);
    expect(long.element().querySelectorAll('[data-hunk]')).toHaveLength(1);
  });

  it('asks for changes to several lines at once, dragged over from a line’s number', async () => {
    const {backend, taskId} = await openTask(at => `${at}/changes`);
    const numbers = file('src/route.ts')
      .element()
      .querySelectorAll('[data-line-number]');

    await userEvent.dragAndDrop(numbers[0]!, numbers[1]!);
    await userEvent.keyboard('Read it from the settings.');
    await page.getByRole('button', {name: 'Save note'}).click();
    await expect
      .element(file('src/route.ts').getByRole('article'))
      .toHaveTextContent('Line 1 · draftEditDeleteRead it from the settings.');
    await ask().click();
    await request()
      .getByRole('button', {name: /^Request changes/})
      .click();

    await expect.element(request()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.requestChanges')).toEqual([
      {
        taskId,
        items: [
          {
            number: 2,
            text: [
              'Read it from the settings.',
              '',
              'src/route.ts, line 1:',
              '```diff',
              '-export const route = null;',
              "+export const route = '/callback';",
              '```',
            ].join('\n'),
          },
        ],
      },
    ]);
  });

  it('adds a work item for what you ask of the whole task, which its page then lists, without stopping the one being done', async () => {
    const {backend, taskId} = await openTask(at => `${at}/changes`);

    await ask().click();
    await request()
      .getByRole('textbox', {name: 'What should change'})
      .fill('Name the timeouts');
    await expect
      .element(request().getByText('Sends what you wrote to Build.'))
      .toBeVisible();
    await request().getByRole('button', {name: 'Request changes'}).click();

    await expect.element(request()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.requestChanges')).toEqual([
      {taskId, text: 'Name the timeouts'},
    ]);
    await page.getByRole('link', {name: 'Back to TUK-1'}).click();
    await expect
      .element(page.getByRole('link', {name: 'Name the timeouts'}))
      .toBeVisible();
    expect(backend.workItems.map(i => [i.number, i.title, i.status])).toEqual([
      [1, 'Google OAuth client', 'done'],
      [2, 'Callback route', 'active'],
      [3, 'Name the timeouts', 'todo'],
    ]);
  });

  it('can only be read once the task is approved: nothing asks for changes', async () => {
    await openTask(
      at => `${at}/changes`,
      (b, taskId) => b.approve(taskId),
    );

    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toBeVisible();
    await expect.element(file('src/client.ts')).toBeVisible();
    expect(ask().elements()).toEqual([]);
    expect(
      page.getByRole('button', {name: /^Add a review note/}).elements(),
    ).toEqual([]);
  });
});
