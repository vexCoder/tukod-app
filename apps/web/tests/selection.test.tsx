import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, seedTask, type Seeded} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const PATCH = `diff --git a/src/a.ts b/src/a.ts
--- a/src/a.ts
+++ b/src/a.ts
@@ -40,1 +40,3 @@
 const z = 0;
+const a = 1;
+const b = 2;
`;

/** The app on this page of tukod, whose TUK-1 Google auth has something of everything. */
async function openAt(
  path: (seeded: Seeded) => string,
  more: (b: FakeBackend, seeded: Seeded) => unknown = () => {},
) {
  await renderAppAfter(async b => {
    const seeded = await seedTask(b);
    const {projectId, taskId} = seeded;
    await b.api.tasks.updateTask({
      id: taskId,
      overview: 'People sign in with Google.',
      leftOut: 'Not GitHub.',
    });
    await addItem(b, seeded, 'Users table');
    await b.api.tasks.questions.askQuestion({taskId, text: 'Which library?'});
    await b.api.tasks.board.commentOnTask({taskId, text: 'Keep it small.'});
    await b.api.projects.facts.setFact({
      projectId,
      key: 'glance.orm',
      label: 'ORM',
      value: 'Drizzle on SQLite',
      labelIds: [],
    });
    await more(b, seeded);
    return path(seeded);
  });
}

const main = () => page.getByRole('main');

/** What Ctrl+A outside a text box takes. */
async function selectedAll(): Promise<string> {
  (document.activeElement as HTMLElement | null)?.blur();
  await userEvent.keyboard('{Control>}a{/Control}');
  return getSelection()!.toString();
}

describe('selecting text in the app', () => {
  it('takes a ticket’s own words, not the page’s', async () => {
    await openAt(
      ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}`,
    );
    await expect.element(main().getByText('Keep it small.')).toBeVisible();

    let all = await selectedAll();
    for (const tab of ['Scope', 'Work items']) {
      await main()
        .getByRole('tab', {name: new RegExp(`^${tab}`)})
        .click();
      await expect
        .element(main().getByRole('region', {name: tab, exact: true}).first())
        .toBeVisible();
      all += await selectedAll();
    }

    for (const words of [
      'TUK-1',
      'Google auth',
      'People sign in with Google.',
      'Not GitHub.',
      'Users table',
      'Which library?',
      'Keep it small.',
    ]) {
      expect(all).toContain(words);
    }
    for (const label of [
      'Activity',
      'Left out',
      'Work items',
      'Overview',
      'Facts',
    ]) {
      expect(all).not.toContain(label);
    }
  });

  it('takes nothing from the board', async () => {
    await openAt(({projectId}) => `/projects/${projectId}/tasks`);
    await expect
      .element(main().getByRole('article', {name: 'TUK-1 Google auth'}))
      .toBeVisible();

    expect(await selectedAll()).toBe('');
  });

  it('takes the facts, with their labels', async () => {
    await openAt(({projectId}) => `/projects/${projectId}/facts`);
    await expect.element(main().getByText('Drizzle on SQLite')).toBeVisible();

    const all = await selectedAll();

    expect(all).toContain('ORM');
    expect(all).toContain('Drizzle on SQLite');
    expect(all).toContain('glance.orm');
    expect(all).not.toContain('Add ');
  });

  it('copies code from a diff, without its line numbers', async () => {
    await openAt(
      ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}/changes`,
      (b, {taskId}) => {
        b.setDiff(taskId, PATCH);
      },
    );
    await expect.element(main().getByText('const a = 1;')).toBeVisible();

    const all = await selectedAll();

    expect(all).toContain('src/a.ts');
    expect(all).toContain('const a = 1;\nconst b = 2;');
    expect(all).not.toContain('41');
  });

  it('copies what is double-clicked in a chat’s message', async () => {
    let copied = '';
    document.addEventListener('copy', () => {
      copied = getSelection()!.toString();
    });
    await openAt(
      ({projectId, taskId}) => `/projects/${projectId}/tasks/${taskId}`,
    );

    await main()
      .getByText('Keep it small.')
      .dblClick({position: {x: 8, y: 8}});
    await userEvent.keyboard('{Control>}c{/Control}');

    expect(copied.trim()).toBe('Keep');
  });
});
