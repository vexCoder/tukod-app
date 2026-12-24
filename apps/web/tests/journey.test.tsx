import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {callsTo} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const PATCH = `diff --git a/src/auth/google.ts b/src/auth/google.ts
new file mode 100644
--- /dev/null
+++ b/src/auth/google.ts
@@ -0,0 +1,2 @@
+export const TIMEOUT = 30;
+export const login = () => exchange(TIMEOUT);
diff --git a/src/app/login.tsx b/src/app/login.tsx
--- a/src/app/login.tsx
+++ b/src/app/login.tsx
@@ -1,2 +1,2 @@
 import {Button} from '@/ui';
-export const Login = () => <form />;
+export const Login = () => <Button>Google</Button>;
`;

const main = () => page.getByRole('main');
const card = () => main().getByRole('article', {name: 'TUK-1 Google auth'});
const column = (name: string) =>
  main().getByRole('region', {name, exact: true});
const property = (name: string) =>
  page
    .getByRole('complementary', {name: 'Properties'})
    .getByRole('region', {name});
/** The work items' rows on the task's page: where each is, its number and title. */
const steps = () =>
  main()
    .getByRole('region', {name: 'No milestone'})
    .getByRole('link')
    .elements()
    .map(link => {
      const row = link.parentElement!;
      const mark = row
        .querySelector('[role="img"]')
        ?.getAttribute('aria-label');
      return `${mark}: ${row.textContent}`;
    });

async function addWorkItem(title: string) {
  await main().getByRole('button', {name: 'Add work item'}).click();
  const form = page.getByRole('form', {name: /^Add W\d$/});
  await form.getByLabelText('Title').fill(title);
  await form.getByRole('button', {name: 'Add'}).click();
  await expect.element(form).not.toBeInTheDocument();
}

/** The runner is through with every work item: the workflow moves the task to Review. */
function toReview(b: FakeBackend, taskId: string, session: string) {
  b.setStatus(session, 'idle');
  b.changeTask(taskId, {
    columnId: b.columns.find(c => c.name === 'Review')!.id,
  });
  b.taskSays(taskId, 'moved', {
    from: 'In progress',
    to: 'Review',
    by: 'workflow',
    colors: {from: 'amber', to: 'blue'},
  });
}

describe('a task, from the idea to archived', () => {
  it('is made, planned, started, talked about, reviewed, asked to change, done, and archived', async () => {
    const {backend} = await renderAppAfter(async b => {
      const {projectId} = withProject(b, 'tukod');
      return `/projects/${projectId}/tasks`;
    });

    // Made on the board, where its card opens its page.
    await column('To do').getByRole('button', {name: 'New task'}).click();
    const dialog = page.getByRole('dialog', {name: 'New task'});
    await dialog.getByLabelText('Title').fill('Google auth');
    await dialog.getByRole('button', {name: 'Add task'}).click();
    await expect.element(dialog).not.toBeInTheDocument();
    await card().getByRole('link', {name: 'Google auth'}).click();
    const taskId = backend.tasks[0]!.id;

    // Planned: two work items, in the order they are done.
    await main()
      .getByRole('tab', {name: /^Work items/})
      .click();
    await addWorkItem('Exchange the code');
    await addWorkItem('Google button');
    await expect
      .poll(steps)
      .toEqual([
        'To do: W1Exchange the codeno tests',
        'To do: W2Google buttonno tests',
      ]);

    // Started by dragging its card to In progress.
    await page.getByRole('link', {name: 'Back to Board'}).click();
    await expect
      .element(card().getByLabelText('0 of 2 work items done'))
      .toBeVisible();
    await card().dropTo(page.getByRole('list', {name: 'In progress cards'}));
    await expect
      .element(column('In progress').getByRole('article'))
      .toBeVisible();
    const build = backend.sessions.find(s => s.agentId !== null)!.id;
    backend.setStatus(build, 'working');
    // Build turns on the first work item itself.
    backend.startItem(taskId, 1);
    await expect.element(card()).toHaveAttribute('data-state', 'working');
    await expect.element(card().getByText('Exchange the code')).toBeVisible();

    // Its page says which work item is being done.
    await card().getByRole('link', {name: 'Google auth'}).click();
    await main()
      .getByRole('tab', {name: /^Work items/})
      .click();
    await expect
      .poll(steps)
      .toEqual([
        'Being done: W1Exchange the codeno tests',
        'To do: W2Google buttonno tests',
      ]);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn progress· Working');

    // Its activity says what the workflow told Build.
    const thread = page.getByRole('log', {name: 'Thread'});
    await expect.element(thread.getByText('Workflow → Build')).toBeVisible();
    await expect
      .element(thread.getByText('Do the work items of TUK-1.').first())
      .toBeVisible();

    // A comment goes in the activity, and never moves it.
    await page
      .getByPlaceholder(
        'Leave a comment: Build will answer. @name another agent to ask them…',
      )
      .fill('Use the existing Button please');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(
        thread
          .getByRole('article', {name: /^You at /})
          .getByText('Use the existing Button please'),
      )
      .toBeVisible();
    backend.agentDoes(build, {type: 'message', text: 'I will, in W2.'});
    await expect.element(thread.getByText('I will, in W2.')).toBeVisible();
    expect(backend.tasks[0]!.columnId).toBe(
      backend.columns.find(c => c.name === 'In progress')!.id,
    );
    await expect
      .poll(() => steps()[0])
      .toBe('Being done: W1Exchange the codeno tests');

    // Both are done, one after the other, and the workflow moves it to Review.
    backend.finishItem(taskId, 1);
    backend.startItem(taskId, 2);
    await expect
      .poll(steps)
      .toEqual([
        'Done: W1Exchange the codeno tests',
        'Being done: W2Google buttonno tests',
      ]);
    backend.finishItem(taskId, 2);
    backend.setDiff(taskId, PATCH, {
      files: [
        {
          path: 'src/auth/google.ts',
          owners: [1],
          added: [{from: 1, to: 2, owners: [1]}],
          deleted: [],
        },
        {
          path: 'src/app/login.tsx',
          owners: [2],
          added: [{from: 2, to: 2, owners: [2]}],
          deleted: [{from: 2, to: 2, owners: [2]}],
        },
      ],
    });
    toReview(backend, taskId, build);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusReview· Idle');
    await expect.element(thread.getByText('Workflow moved it')).toBeVisible();

    // Reviewed in Changes: everything first, then only W1's.
    await page
      .getByRole('navigation', {name: 'tukod pages'})
      .getByRole('link', {name: /^Changes/})
      .click();
    const list = page.getByRole('navigation', {name: 'Changes', exact: true});
    await expect
      .element(list.getByRole('button', {name: 'All changes'}))
      .toHaveAttribute('aria-current', 'true');
    await expect
      .element(page.getByRole('region', {name: 'src/app/login.tsx'}))
      .toBeVisible();
    await list.getByRole('button', {name: 'W1 Exchange the code'}).click();
    await expect
      .element(page.getByRole('region', {name: 'src/app/login.tsx'}))
      .not.toBeInTheDocument();
    const google = page.getByRole('region', {name: 'src/auth/google.ts'});

    // A note on W1's line asks for a change to W1, and it is done again.
    await userEvent.hover(google.getByText('export const TIMEOUT = 30;'));
    await google.getByRole('button', {name: 'Comment on line 1'}).click();
    await userEvent.type(
      page.getByRole('textbox', {name: 'Comment'}),
      'Read it from the settings.',
    );
    await page.getByRole('button', {name: 'Save comment'}).click();
    await main().getByRole('button', {name: 'Request changes, 1'}).click();
    const panel = page.getByRole('form', {name: 'Request changes'});
    await expect
      .element(panel.getByText('Sends 1 comment to Build. W1 is done again.'))
      .toBeVisible();
    await panel.getByRole('button', {name: 'Request changes, 1'}).click();
    await expect.element(panel).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.requestChanges')).toEqual([
      {
        taskId,
        items: [
          {
            number: 1,
            text: 'C1: Read it from the settings.\n\nsrc/auth/google.ts, line 1:\n```diff\n+export const TIMEOUT = 30;\n```',
          },
        ],
        comments: [1],
      },
    ]);
    await page.getByRole('link', {name: 'Back to TUK-1'}).click();
    await main()
      .getByRole('tab', {name: /^Work items/})
      .click();
    await expect
      .poll(steps)
      .toEqual([
        'To do: W1Exchange the codeChanges asked forno tests',
        'Done: W2Google buttonno tests',
      ]);
    // Build, told of it where the task is, turns W1 on again.
    backend.startItem(taskId, 1);
    await expect
      .poll(steps)
      .toEqual([
        'Being done: W1Exchange the codeno tests',
        'Done: W2Google buttonno tests',
      ]);
    await expect
      .element(property('Status'))
      .toMatchTextContent(/^StatusReview/);
    await expect
      .element(
        thread
          .getByRole('article', {name: /^You at /})
          .getByText(/^W1: C1: Read it from the settings\./),
      )
      .toBeVisible();

    // Done again, then moved to Done, like to any other column.
    backend.finishItem(taskId, 1);
    toReview(backend, taskId, build);
    await expect
      .poll(steps)
      .toEqual([
        'Done: W1Exchange the codeno tests',
        'Done: W2Google buttonno tests',
      ]);
    await property('Move to').getByRole('button', {name: 'Done'}).click();
    await expect.element(property('Status')).toMatchTextContent(/^StatusDone/);

    // Archived, its folder goes, and it can only be read.
    await page.getByRole('button', {name: "TUK-1's actions"}).click();
    await page.getByRole('menuitem', {name: 'Archive…'}).click();
    await page.getByRole('button', {name: 'Archive', exact: true}).click();
    await expect
      .element(page.getByRole('region', {name: 'Archived'}))
      .toHaveTextContent(
        'Archived a moment ago.You can read it, not change it.Delete task…',
      );
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves once the task is archived');
    await expect
      .element(page.getByRole('textbox', {name: 'Message'}))
      .not.toBeInTheDocument();
  });
});
