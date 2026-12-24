import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {callsTo} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {held} from '@/testing/held';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const main = () => page.getByRole('main');
const sidebar = () => page.getByRole('navigation', {name: 'tukod pages'});
/** text/faint, as the sidebar shows a cancelled task's entry. */
const FAINT = 'rgb(90, 91, 97)';
const BANNER =
  'Cancelled a moment ago.Its agents are stopped; its worktree and branch are kept.RestoreDelete task…';

interface Seeded {
  projectId: string;
  taskId: string;
}

/**
 * TUK-1, Sign out everywhere, with an open question, a goal and a work item,
 * cancelled when `cancelled`, opened at the page `at` gives.
 */
async function openTask(
  at: (ids: Seeded) => string,
  {
    cancelled = false,
    asking = false,
  }: {
    cancelled?: boolean;
    /** It is in progress, and Build asks to run a command while it does W1. */
    asking?: boolean;
  } = {},
) {
  let ids: Seeded = {projectId: '', taskId: ''};
  const app = await renderAppAfter(async (b: FakeBackend) => {
    const {projectId} = withProject(b, 'tukod');
    const task = await b.api.tasks.createTask({
      projectId,
      title: 'Sign out everywhere',
      type: 'fix',
    });
    await b.api.tasks.goals.addGoal({
      taskId: task.id,
      text: 'Every session ends at once',
    });
    await b.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'End the sessions',
    });
    if (asking) {
      await b.api.tasks.board.moveTask({taskId: task.id, to: 'In progress'});
      const build = b.startItem(task.id, 1);
      b.setStatus(build.id, 'working');
      b.agentDoes(build.id, {
        type: 'permission',
        toolCallId: 't1',
        title: 'pnpm db:migrate',
      });
    }
    await b.api.tasks.questions.askQuestion({
      taskId: task.id,
      text: 'Every device, or this one?',
      options: [{label: 'Every device'}, {label: 'This one'}],
    });
    if (cancelled) await b.api.tasks.cancelTask({id: task.id});
    ids = {projectId, taskId: task.id};
    return at(ids);
  });
  return {...app, ...ids};
}

const taskPage = ({projectId, taskId}: Seeded) =>
  `/projects/${projectId}/tasks/${taskId}`;
const board = ({projectId}: Seeded) => `/projects/${projectId}/tasks`;

const cancelled = () => main().getByRole('region', {name: 'Cancelled'});
const property = (name: string) =>
  page
    .getByRole('complementary', {name: 'Properties'})
    .getByRole('region', {name});
const card = () =>
  main().getByRole('article', {name: 'TUK-1 Sign out everywhere'});

/** Picks an entry of the task's menu on its page. */
async function choose(entry: string) {
  await main().getByRole('button', {name: "TUK-1's actions"}).click();
  await page.getByRole('menuitem', {name: entry}).click();
}

/** Shows only the board's cancelled tasks. */
async function showCancelled() {
  await page
    .getByRole('banner')
    .getByRole('button', {name: /^Status/})
    .click();
  await page.getByRole('option', {name: 'Cancelled'}).click();
  await userEvent.keyboard('{Escape}');
}

describe('cancelling a task', () => {
  it('cancels it from its page’s menu, which then can only be read, under its banner', async () => {
    const {backend, taskId} = await openTask(taskPage);
    await main()
      .getByRole('tab', {name: /^Goals/})
      .click();
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .toBeInTheDocument();

    await choose('Cancel task…');
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    await expect.element(cancelled()).toHaveTextContent(BANNER);
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([{id: taskId}]);
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Cancelled');
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves while the task is cancelled');
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .not.toBeInTheDocument();
    await expect
      .element(main().getByRole('button', {name: /^Edit /}))
      .not.toBeInTheDocument();
    // Its question can't be answered: nothing can be picked or written.
    await main()
      .getByRole('tab', {name: /^Questions/})
      .click();
    await expect
      .element(main().getByRole('button', {name: 'Every device'}))
      .toBeDisabled();
    await expect
      .element(main().getByRole('textbox', {name: 'Your own words'}))
      .toBeDisabled();
    // Nor is there a box to comment.
    await expect
      .element(
        page.getByText('Its agents are stopped. Restore the task to comment.'),
      )
      .toBeVisible();
    expect(page.getByRole('textbox', {name: 'Message'}).elements()).toEqual([]);
  });

  it('keeps it when you think better of it', async () => {
    const {backend} = await openTask(taskPage);

    await choose('Cancel task…');
    await page.getByRole('button', {name: 'Keep it'}).click();

    await expect
      .element(page.getByRole('alertdialog', {name: 'Cancel TUK-1?'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([]);
    expect(cancelled().elements()).toEqual([]);
  });

  it('stops what its agents do, and shows no ask of theirs until it is restored', async () => {
    const {backend} = await openTask(taskPage, {asking: true});
    const ask = () => page.getByText('pnpm db:migrate');
    await expect.element(ask()).toBeVisible();

    await choose('Cancel task…');
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    await expect.element(cancelled()).toBeVisible();
    await expect.element(ask()).not.toBeInTheDocument();
    expect(backend.workItems.map(i => i.status)).toEqual(['todo']);
  });

  it('restores it from its banner to the first column, and it can be edited again', async () => {
    const {backend, taskId} = await openTask(taskPage, {
      cancelled: true,
      asking: true,
    });
    await main()
      .getByRole('tab', {name: /^Goals/})
      .click();
    await expect.element(cancelled()).toHaveTextContent(BANNER);

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .toBeInTheDocument();
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Waiting');
    await expect
      .element(page.getByRole('textbox', {name: 'Message'}))
      .toBeVisible();
  });

  it('is on the board only under Cancelled, faint: it asks nothing and doesn’t move', async () => {
    const {backend} = await openTask(board, {cancelled: true, asking: true});
    await expect
      .element(main().getByRole('region', {name: 'In progress'}))
      .toBeVisible();
    expect(card().elements()).toEqual([]);

    await showCancelled();

    await expect.element(card()).toBeVisible();
    await expect.element(card()).toHaveAttribute('data-state', 'idle');
    expect(
      card()
        .getByText(/^Needs you/)
        .elements(),
    ).toEqual([]);
    (card().getByRole('link').element() as HTMLElement).focus();
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
  });

  it('lists the open cancelled task in the sidebar, faint, and restores it from a right-click there', async () => {
    const {backend, taskId} = await openTask(taskPage, {cancelled: true});
    const entry = sidebar().getByRole('button', {
      name: 'TUK-1 Sign out everywhere',
    });
    await expect.element(entry).toBeVisible();
    expect(getComputedStyle(entry.element()).color).toBe(FAINT);

    await entry.click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Restore task'}).click();

    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
    await expect.element(cancelled()).not.toBeInTheDocument();
  });

  it('cancels it from a right-click in the sidebar, and it leaves the board', async () => {
    const {backend, taskId} = await openTask(board);
    await expect.element(card()).toBeVisible();

    await sidebar()
      .getByRole('button', {name: 'TUK-1 Sign out everywhere'})
      .click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Cancel task…'}).click();
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    await expect.element(card()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([{id: taskId}]);
    // None of its pages is open, so the sidebar lists it no more.
    await expect
      .element(sidebar().getByText('Sign out everywhere'))
      .not.toBeInTheDocument();
  });
});

describe('a cancelled task’s work item', () => {
  const item = ({projectId, taskId}: Seeded) =>
    `/projects/${projectId}/tasks/${taskId}/items/1`;
  it('can only be read, under its banner: nothing is edited, removed, tested or labelled', async () => {
    await openTask(item, {cancelled: true, asking: true});

    await expect.element(cancelled()).toHaveTextContent(BANNER);
    await expect
      .element(main().getByRole('heading', {name: 'End the sessions'}))
      .toBeVisible();
    for (const name of [
      'Edit',
      'Remove W1',
      'Add a test case',
      'Add a label',
    ]) {
      await expect
        .element(page.getByRole('button', {name, exact: true}))
        .not.toBeInTheDocument();
    }
    await expect
      .element(property('Labels'))
      .toHaveTextContent('LabelsNo labels');
  });

  it('can be edited again once restored from its banner', async () => {
    await openTask(item, {cancelled: true, asking: true});

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', {name: 'Edit', exact: true}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Add a test case'}))
      .toBeVisible();
  });
});

describe('archiving a task', () => {
  it('archives it from its page’s menu: it can only be read there, leaves the board, and is in the list under Archived', async () => {
    const {backend, history, projectId, taskId} = await openTask(taskPage);
    await main()
      .getByRole('tab', {name: /^Goals/})
      .click();
    const going = held();
    backend.cleanHeld = going.promise;

    await choose('Archive…');
    await page.getByRole('button', {name: 'Archive', exact: true}).click();

    // While its folder goes, it can only be read already.
    await expect
      .element(main().getByRole('region', {name: 'Archiving'}))
      .toBeVisible();
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .not.toBeInTheDocument();
    going.resolve();
    await expect
      .element(main().getByRole('region', {name: 'Archived'}))
      .toHaveTextContent(
        'Archived a moment ago.You can read it, not change it.Delete task…',
      );
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Archived');
    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderGone: the task is archived');
    expect(callsTo(backend, 'tasks.archiveTask')).toEqual([{id: taskId}]);

    history.push(`/projects/${projectId}/tasks`);
    await expect
      .element(main().getByRole('region', {name: 'To do'}))
      .toBeVisible();
    expect(card().elements()).toEqual([]);
    history.push(`/projects/${projectId}/list`);
    const group = main().getByRole('button', {name: 'Archived, 1'});
    await expect.element(group).toHaveAttribute('aria-expanded', 'false');
    await group.click();
    await expect
      .element(main().getByRole('link', {name: 'Sign out everywhere'}))
      .toBeVisible();
  });

  it('says on its card why its folder couldn’t go, and archives it on Try again', async () => {
    const {backend} = await openTask(board);
    backend.cleanFails =
      'A program is using its folder. Close it, then try again.';
    await card().getByRole('link').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Archive…'}).click();
    await page.getByRole('button', {name: 'Archive', exact: true}).click();
    await expect
      .element(
        card().getByText(
          'Not archived: A program is using its folder. Close it, then try again.',
        ),
      )
      .toBeVisible();

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    backend.cleanFails = null;
    await card().getByRole('button', {name: 'Try again'}).click();

    await expect.element(card()).not.toBeInTheDocument();
    expect(backend.tasks[0]?.archivedAt).toEqual(expect.any(Date));
  });
});

describe('deleting a task', () => {
  it('deletes it from its page’s menu, and goes to the board', async () => {
    const {backend, history, projectId, taskId} = await openTask(taskPage);

    await choose('Delete task…');
    await page.getByRole('button', {name: 'Delete task', exact: true}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks`);
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([{id: taskId}]);
    await expect
      .element(main().getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect.element(card()).not.toBeInTheDocument();
    await expect
      .element(sidebar().getByText('Sign out everywhere'))
      .not.toBeInTheDocument();
  });

  it('deletes it from a right-click in the sidebar, staying on the board', async () => {
    const {backend, history, projectId, taskId} = await openTask(board);
    await expect.element(card()).toBeVisible();

    await sidebar()
      .getByRole('button', {name: 'TUK-1 Sign out everywhere'})
      .click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Delete task…'}).click();
    await page.getByRole('button', {name: 'Delete task', exact: true}).click();

    await expect.element(card()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([{id: taskId}]);
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
  });

  it('offers to archive it instead, which keeps it', async () => {
    const {backend, taskId} = await openTask(taskPage);

    await choose('Delete task…');
    await page.getByRole('button', {name: 'Archive it instead'}).click();
    await page
      .getByRole('alertdialog', {name: 'Archive TUK-1?'})
      .getByRole('button', {name: 'Archive'})
      .click();

    await expect
      .element(main().getByRole('region', {name: 'Archived'}))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.archiveTask')).toEqual([{id: taskId}]);
    expect(callsTo(backend, 'tasks.deleteTask')).toEqual([]);
  });
});
