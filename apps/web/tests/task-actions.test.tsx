import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a row's title, line and meta.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const main = () => page.getByRole('main');
const sidebar = () => page.getByRole('navigation', {name: 'tukod pages'});
/** text/faint, as the sidebar shows a cancelled task's entry. */
const FAINT = 'rgb(90, 91, 97)';
const BANNER =
  'Cancelled a moment ago.Its agents are stopped; its worktree and branch are kept.RestoreRemove…';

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
    /** W1's agent is working, asking to run a command. */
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
    await b.api.tasks.questions.askQuestion({
      taskId: task.id,
      text: 'Every device, or this one?',
      options: [{label: 'Every device'}, {label: 'This one'}],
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
      const w1 = b.addWorkItemSession(task.id, 1);
      b.setStatus(w1.id, 'working');
      b.agentDoes(w1.id, {
        type: 'permission',
        toolCallId: 't1',
        title: 'pnpm db:migrate',
      });
    }
    if (cancelled) await b.api.tasks.cancelTask({id: task.id});
    ids = {projectId, taskId: task.id};
    return at(ids);
  });
  return {...app, ...ids};
}

const plan = ({projectId, taskId}: Seeded) =>
  `/projects/${projectId}/tasks/${taskId}/plan`;
const board = ({projectId, taskId}: Seeded) =>
  `/projects/${projectId}/tasks/${taskId}/board`;
const tasks = ({projectId}: Seeded) => `/projects/${projectId}/tasks`;

const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

const cancelled = () => main().getByRole('region', {name: 'Cancelled'});
const start = () => page.getByRole('button', {name: 'Start'});
/** The board's columns and cards, which a cancelled task's dims. */
const columns = () =>
  document.querySelector<HTMLElement>('[aria-roledescription="board"]')!;

describe('cancelling a task', () => {
  it('cancels it from its plan’s menu, which then can only be read, under its banner', async () => {
    const {backend, taskId} = await openTask(plan);
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .toBeInTheDocument();

    await main().getByRole('button', {name: "TUK-1's actions"}).click();
    await page.getByRole('menuitem', {name: 'Cancel task…'}).click();
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    await expect.element(cancelled()).toHaveTextContent(BANNER);
    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([{id: taskId}]);
    await expect
      .element(main().getByText('Cancelled', {exact: true}))
      .toBeVisible();
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .not.toBeInTheDocument();
    await expect
      .element(main().getByRole('button', {name: /^Edit /}))
      .not.toBeInTheDocument();
    // Its question can't be answered: nothing can be picked or written.
    await expect
      .element(main().getByRole('radio', {name: 'Every device'}))
      .toBeDisabled();
    await expect
      .element(main().getByRole('textbox', {name: 'Your own words'}))
      .toBeDisabled();
    await expect
      .element(main().getByRole('button', {name: 'Answer'}))
      .toBeDisabled();
    await expect.element(start()).toBeDisabled();
    expect(getComputedStyle(start().element()).opacity).toBe('0.3');
  });

  it('restores it from its banner, and the plan can be edited again', async () => {
    const {backend, taskId} = await openTask(plan, {cancelled: true});
    await expect.element(cancelled()).toHaveTextContent(BANNER);

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
    await expect
      .element(main().getByRole('button', {name: 'Add goal'}))
      .toBeInTheDocument();
    await expect.element(start()).toBeEnabled();
  });

  it('shows its board dimmed under its banner: nothing on it glows, asks, moves, starts or is added', async () => {
    await openTask(board, {cancelled: true, asking: true});

    await expect.element(cancelled()).toHaveTextContent(BANNER);
    await expect.element(start()).toBeDisabled();
    expect(getComputedStyle(start().element()).opacity).toBe('0.3');
    const w1 = page.getByRole('article', {name: 'W1 End the sessions'});
    await expect.element(w1).toBeVisible();
    await expect.element(w1).not.toHaveAttribute('data-state', 'working');
    await expect
      .element(w1.getByText('pnpm db:migrate'))
      .not.toBeInTheDocument();
    await expect
      .element(main().getByRole('button', {name: /^Add /}))
      .not.toBeInTheDocument();
    await expect
      .poll(() => Number(getComputedStyle(columns()).opacity))
      .toBeCloseTo(0.55);
    // The banner itself is at full strength.
    expect(getComputedStyle(cancelled().element()).opacity).toBe('1');
  });

  it('lists the open cancelled task in the sidebar, faint, and restores it from a right-click there', async () => {
    const {backend, taskId} = await openTask(plan, {cancelled: true});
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

  it('cancels it from a right-click on its row, which then waits under Cancelled with Restore', async () => {
    const {backend, taskId} = await openTask(tasks);
    const row = main().getByRole('link', {name: 'Sign out everywhere'});
    await expect.element(row).toBeVisible();

    await row.click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Cancel task…'}).click();
    await page.getByRole('button', {name: 'Cancel task', exact: true}).click();

    expect(callsTo(backend, 'tasks.cancelTask')).toEqual([{id: taskId}]);
    await main().getByRole('button', {name: 'Cancelled, 1'}).click();
    await userEvent.unhover(row);
    await expect
      .element(
        main().getByText(
          'Cancelled a moment ago · its worktree and branch are kept',
        ),
      )
      .toBeVisible();
    // Its title is muted.
    expect(getComputedStyle(row.element().querySelector('span')!).color).toBe(
      'rgb(138, 139, 145)',
    );
    await main().getByRole('button', {name: 'Restore'}).click();
    await expect
      .element(main().getByRole('button', {name: 'Cancelled, 1'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.restoreTask')).toEqual([{id: taskId}]);
  });
});

describe('a cancelled task’s work item', () => {
  const item = ({projectId, taskId}: Seeded) =>
    `/projects/${projectId}/tasks/${taskId}/items/1`;
  const property = (name: string) =>
    page.getByRole('region', {name, exact: true});

  it('can only be read, under its banner: nothing is edited, moved, approved, tagged, commented or answered', async () => {
    await openTask(item, {cancelled: true, asking: true});

    await expect.element(cancelled()).toHaveTextContent(BANNER);
    await expect.element(start()).toBeDisabled();
    expect(getComputedStyle(start().element()).opacity).toBe('0.3');
    await expect
      .element(main().getByRole('heading', {name: 'End the sessions'}))
      .toBeVisible();
    for (const name of ['Edit', 'Remove W1', 'Add a test case', 'Approve']) {
      await expect
        .element(page.getByRole('button', {name, exact: true}))
        .not.toBeInTheDocument();
    }
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves while the task is cancelled');
    await expect.element(property('Tags')).toHaveTextContent('TagsNo tags');
    await expect
      .element(page.getByRole('textbox', {name: 'Message'}))
      .not.toBeInTheDocument();
    await expect
      .element(
        page.getByText('Its agents are stopped. Restore the task to comment.'),
      )
      .toBeVisible();
    await expect
      .element(page.getByText('pnpm db:migrate'))
      .not.toBeInTheDocument();
  });

  it('can be worked again once restored from its banner', async () => {
    await openTask(item, {cancelled: true, asking: true});

    await cancelled().getByRole('button', {name: 'Restore'}).click();

    await expect.element(cancelled()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', {name: 'Edit', exact: true}))
      .toBeVisible();
    await expect
      .element(page.getByRole('textbox', {name: 'Message'}))
      .toBeVisible();
    await expect.element(page.getByText('pnpm db:migrate')).toBeVisible();
  });
});

describe('removing a task', () => {
  it('removes it from its plan’s menu, and goes to the project’s Tasks', async () => {
    const {backend, history, projectId, taskId} = await openTask(plan);

    await main().getByRole('button', {name: "TUK-1's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove task…'}).click();
    await page.getByRole('button', {name: 'Remove task', exact: true}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks`);
    expect(callsTo(backend, 'tasks.removeTask')).toEqual([{id: taskId}]);
    await expect
      .element(main().getByRole('link', {name: 'Sign out everywhere'}))
      .not.toBeInTheDocument();
    await expect.element(sidebar()).toBeVisible();
    await expect
      .element(sidebar().getByText('Sign out everywhere'))
      .not.toBeInTheDocument();
  });

  it('removes it from the … of its row, staying on Tasks', async () => {
    const {backend, history, projectId, taskId} = await openTask(tasks);
    const row = main().getByRole('link', {name: 'Sign out everywhere'});
    await row.hover();

    await main().getByRole('button', {name: "TUK-1's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove task…'}).click();
    await page.getByRole('button', {name: 'Remove task', exact: true}).click();

    await expect.element(row).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.removeTask')).toEqual([{id: taskId}]);
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
  });
});
