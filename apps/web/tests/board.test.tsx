import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, callsTo, seedTask} from '@/features/tasks/testing/seed';
import type {TaskType} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it, so the bar's filters and cells fit.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

type ColumnKey = 'todo' | 'doing' | 'review' | 'done';

/** The ids a board's tests use: the project, its board's columns, and its tasks by key. */
interface Seeded {
  projectId: string;
  column: Record<ColumnKey, string>;
  buildId: string;
  task: Record<
    'TUK-1' | 'TUK-2' | 'TUK-3' | 'TUK-4' | 'TUK-5' | 'TUK-6',
    string
  >;
}

/**
 * tukod's board on Default: Google auth in progress with its second of three
 * work items being done, a fix and an empty docs task in To do, one waiting
 * in Review, one approved in Done, and one cancelled.
 */
async function seedBoard(b: FakeBackend): Promise<Seeded> {
  const first = await seedTask(b);
  const {projectId, column, buildId} = first;
  const add = async (title: string, type: TaskType) =>
    (await b.api.tasks.createTask({projectId, title, type})).id;

  await b.api.tasks.updateTask({
    id: first.taskId,
    goal: 'People sign in with Google.\nAnd stay signed in.',
  });
  await addItem(b, first, 'Users table', {status: 'done'});
  await addItem(b, first, 'Google OAuth client');
  await addItem(b, first, 'Callback route');
  for (const [number, status] of [
    [1, 'passed'],
    [2, 'untested'],
  ] as const) {
    const made = await b.api.tasks.testCases.addTestCase({
      taskId: first.taskId,
      number,
      text: 'A case',
    });
    b.testCases.find(t => t.id === made.id)!.status = status;
  }
  await b.api.tasks.board.moveTask({taskId: first.taskId, to: column.doing});
  b.startItem(first.taskId, 2);

  const fix = await add('Stop runs outliving the board', 'fix');
  await addItem(b, {taskId: fix}, 'End them with the app');
  const docs = await add('Workflow docs', 'docs');
  const review = await add('Show one diff per task', 'feat');
  await addItem(b, {taskId: review}, 'Tint each line', {status: 'done'});
  await b.api.tasks.board.moveTask({taskId: review, to: column.review});
  const approved = await add('Plain worktrees', 'chore');
  await addItem(b, {taskId: approved}, 'Make them', {status: 'done'});
  await b.api.tasks.board.moveTask({taskId: approved, to: column.done});
  b.approve(approved);
  const old = await add('An old idea', 'chore');
  await b.api.tasks.cancelTask({id: old});

  return {
    projectId,
    column,
    buildId,
    task: {
      'TUK-1': first.taskId,
      'TUK-2': fix,
      'TUK-3': docs,
      'TUK-4': review,
      'TUK-5': approved,
      'TUK-6': old,
    },
  };
}

/** The app on tukod's board, seeded, and then as `more` says. */
async function openBoard(more?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const app = await renderAppAfter(async b => {
    seeded = await seedBoard(b);
    await more?.(b, seeded);
    return `/projects/${seeded.projectId}/tasks`;
  });
  await expect.element(column('To do')).toBeVisible();
  return {...app, ...seeded};
}

const main = () => page.getByRole('main');
const bar = () => page.getByRole('banner');
const sidebar = (project = 'tukod') =>
  page.getByRole('navigation', {name: `${project} pages`});
const newTask = () => page.getByRole('dialog', {name: 'New task'});
const column = (name: string) =>
  main().getByRole('region', {name, exact: true});
const card = (name: string) => main().getByRole('article', {name});
/** The cards in a column, top to bottom. */
const cardsIn = (name: string) =>
  column(name)
    .getByRole('article')
    .elements()
    .map(c => c.getAttribute('aria-label'));

const AUTH = 'TUK-1 Google auth';
const FIX = 'TUK-2 Stop runs outliving the board';
const DOCS = 'TUK-3 Workflow docs';
const DIFF = 'TUK-4 Show one diff per task';
const PLAIN = 'TUK-5 Plain worktrees';
const OLD = 'TUK-6 An old idea';

describe('the project’s board', () => {
  it('shows each column with its head and count, naming no agent, and its tasks by number, without the cancelled', async () => {
    await openBoard();

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Board'}))
      .toBeVisible();
    await expect.element(bar().getByText('5', {exact: true})).toBeVisible();
    expect(
      main()
        .getByRole('heading', {level: 2})
        .elements()
        .map(h => h.getAttribute('aria-label')),
    ).toEqual(['To do, 2', 'In progress, 1', 'Review, 1', 'Done, 1']);
    expect(cardsIn('To do')).toEqual([FIX, DOCS]);
    expect(cardsIn('In progress')).toEqual([AUTH]);
    expect(cardsIn('Review')).toEqual([DIFF]);
    expect(cardsIn('Done')).toEqual([PLAIN]);
  });

  it('shows on a card how many work items are done, its tests, its type and its goal’s first line', async () => {
    await openBoard();
    const auth = card(AUTH);

    await expect
      .element(auth.getByLabelText('1 of 3 work items done'))
      .toHaveTextContent('1/3');
    await expect
      .element(auth.getByLabelText('1 of 2 tests passed'))
      .toHaveTextContent('1/2');
    await expect.element(auth.getByText('feat', {exact: true})).toBeVisible();
    await expect
      .element(auth.getByText('People sign in with Google.', {exact: true}))
      .toBeVisible();
    // One with nothing planned counts nothing.
    expect(
      card(DOCS)
        .getByLabelText(/work items done|tests passed/)
        .elements(),
    ).toEqual([]);
  });

  it('counts the work items again as the board does them', async () => {
    const {backend, task} = await openBoard();

    backend.finishItem(task['TUK-1'], 2);

    await expect
      .element(card(AUTH).getByLabelText('2 of 3 work items done'))
      .toBeVisible();
  });

  it('says on a card which work item is being done, and that it needs you once its agent asks', async () => {
    const {backend, task} = await openBoard();
    const build = backend.sessions.find(
      s => s.taskId === task['TUK-1'] && s.agentId !== null,
    )!;
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'idle');

    backend.setStatus(build.id, 'working');

    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'working');
    await expect.element(card(AUTH).getByText('W2')).toBeVisible();
    await expect
      .element(card(AUTH).getByText('Google OAuth client'))
      .toBeVisible();

    backend.agentDoes(build.id, {
      type: 'permission',
      toolCallId: 't9',
      title: 'pnpm db:migrate',
    });

    await expect
      .element(card(AUTH).getByText('Needs you: An agent asks for permission.'))
      .toBeVisible();
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'idle');
  });

  it('says on a card what it asks you', async () => {
    const {backend, task} = await openBoard();

    await backend.api.tasks.questions.askQuestion({
      taskId: task['TUK-3'],
      text: 'Which pages should it cover?',
    });

    await expect
      .element(card(DOCS).getByText('Needs you: Which pages should it cover?'))
      .toBeVisible();
  });

  describe('in a window its columns don’t fit', () => {
    beforeEach(async () => {
      await page.viewport(900, 700);
    });
    /** The columns' scroll area: what is cut off is in it. */
    const area = () => {
      let element = column('To do').element().parentElement!;
      while (getComputedStyle(element).overflowX !== 'auto') {
        element = element.parentElement!;
      }
      return element;
    };
    const press = (type: string, target: Element, x: number, y: number) =>
      target.dispatchEvent(
        new PointerEvent(type, {
          bubbles: true,
          cancelable: true,
          button: 0,
          buttons: 1,
          isPrimary: true,
          pointerId: 1,
          pointerType: 'mouse',
          clientX: x,
          clientY: y,
        }),
      );

    it('reaches the last column with the wheel, with room after it as before the first', async () => {
      await openBoard();
      const box = (name: string) =>
        column(name).element().getBoundingClientRect();
      const start = box('To do').left - area().getBoundingClientRect().left;

      await userEvent.wheel(card(FIX), {delta: {y: 2000}});

      await expect
        .poll(() =>
          Math.round(area().getBoundingClientRect().right - box('Done').right),
        )
        .toBe(Math.round(start));
    });

    it('scrolls towards the edge a card is dragged to', async () => {
      await openBoard();
      const fix = card(FIX).element();
      const from = fix.getBoundingClientRect();
      const page = area().getBoundingClientRect();
      expect(area().scrollLeft).toBe(0);

      press('pointerdown', fix, from.left + 40, from.top + 20);
      press('pointermove', fix, from.left + 80, from.top + 20);
      press('pointermove', fix, page.right - 6, from.top + 20);

      await expect.poll(() => area().scrollLeft).toBeGreaterThan(100);
      press('pointercancel', fix, page.right - 6, from.top + 20);
    });
  });

  it('moves a card as an agent or the workflow moves its task', async () => {
    const {backend, task, column: columns} = await openBoard();

    backend.changeTask(task['TUK-1'], {columnId: columns.review});

    await expect.poll(() => cardsIn('Review')).toEqual([AUTH, DIFF]);
    expect(cardsIn('In progress')).toEqual([]);
  });

  it('opens a task’s page from its card', async () => {
    const {history, projectId, task} = await openBoard();

    await card(AUTH).getByRole('link', {name: 'Google auth'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${task['TUK-1']}`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
  });
});

/** Focuses a card's title, as tabbing to it would. */
function focus(name: string) {
  (card(name).getByRole('link').element() as HTMLElement).focus();
}

/** Moves a card by keys: picked up, along the columns, and put down. */
async function moveByKeys(name: string, ...arrows: string[]) {
  focus(name);
  await userEvent.keyboard(' ');
  for (const arrow of arrows) await userEvent.keyboard(`{${arrow}}`);
  await userEvent.keyboard(' ');
}

const movesAsked = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.board.moveTask');
/** What a task's agents were told, in order. */
const told = (backend: FakeBackend, taskId: string) =>
  backend.events
    .filter(
      e =>
        e.type === 'prompt' &&
        backend.sessions.find(s => s.id === e.sessionId)?.taskId === taskId,
    )
    .map(e => (e.data as {text: string}).text);
const approval = (key: string) =>
  page.getByRole('alertdialog', {name: `Approve ${key}?`});

describe('moving a task', () => {
  it('starts it as its card is dropped in In progress: Build is told, and its card names the work item once Build turns it on', async () => {
    const {backend, task, column: columns} = await openBoard();

    await card(FIX).dropTo(page.getByRole('list', {name: 'In progress cards'}));

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH, FIX]);
    expect(movesAsked(backend)).toEqual([
      {taskId: task['TUK-2'], to: columns.doing},
    ]);
    expect(told(backend, task['TUK-2'])).toEqual([
      'Do the work items of TUK-2.',
    ]);
    expect(
      backend.workItems.find(i => i.taskId === task['TUK-2'])?.status,
    ).toBe('todo');
    expect(cardsIn('To do')).toEqual([DOCS]);

    backend.setStatus(backend.startItem(task['TUK-2'], 1).id, 'working');

    await expect
      .element(card(FIX).getByText('End them with the app'))
      .toBeVisible();
  });

  it('stops it as its card goes back to To do by keys, its work item to do again', async () => {
    const {
      backend,
      task,
      column: columns,
    } = await openBoard((b, {task: tasks}) => {
      const build = b.sessions.find(
        s => s.taskId === tasks['TUK-1'] && s.agentId !== null,
      )!;
      b.setStatus(build.id, 'working');
    });
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'working');

    await moveByKeys(AUTH, 'ArrowLeft');

    await expect.poll(() => cardsIn('To do')).toEqual([AUTH, FIX, DOCS]);
    expect(movesAsked(backend)).toEqual([
      {taskId: task['TUK-1'], to: columns.todo},
    ]);
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'idle');
    expect(
      backend.workItems
        .filter(i => i.taskId === task['TUK-1'])
        .map(i => i.status),
    ).toEqual(['done', 'todo', 'todo']);
  });

  it('dims the columns that would refuse a card while it is up, saying why, and asks again on each pick-up', async () => {
    const {backend, task} = await openBoard();
    const chip = () =>
      column('Review').getByText(
        'Won’t take TUK-2: Finish first: W1 End them with the app',
      );

    focus(FIX);
    await userEvent.keyboard(' ');

    await expect.element(chip()).toBeVisible();
    expect(
      ['To do', 'In progress', 'Review', 'Done'].filter(name =>
        column(name).element().hasAttribute('data-refuses'),
      ),
    ).toEqual(['Review', 'Done']);
    await userEvent.keyboard('{Escape}');
    await expect.element(chip()).not.toBeInTheDocument();
    focus(FIX);
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{Escape}');

    await expect
      .poll(() => callsTo(backend, 'tasks.board.moveChecks'))
      .toEqual([{taskId: task['TUK-2']}, {taskId: task['TUK-2']}]);
    expect(movesAsked(backend)).toEqual([]);
  });

  it('keeps a task with no work items out of Review, saying why on its card and in a toast that fades', async () => {
    const {backend} = await openBoard();

    await moveByKeys(DOCS, 'ArrowRight', 'ArrowRight');

    const toast = page.getByRole('status').filter({hasText: 'refused by'});
    await expect
      .element(toast)
      .toHaveTextContent(
        'TUK-3 can’t move to Review: Finish first: its work items (it has none yet).refused by Default',
      );
    await expect.poll(() => cardsIn('To do')).toEqual([FIX, DOCS]);
    await expect
      .element(
        card(DOCS).getByText(
          'Move to Review refused: Finish first: its work items (it has none yet)',
        ),
      )
      .toBeVisible();
    expect(card(DOCS).element().hasAttribute('data-refused')).toBe(true);
    expect(movesAsked(backend)).toHaveLength(1);
    await expect.element(toast, {timeout: 6000}).not.toBeInTheDocument();
  });

  it('starts a task with no work items and an unanswered question: nothing checks that it is ready', async () => {
    const {backend, task} = await openBoard((b, {task: tasks}) =>
      b.api.tasks.questions.askQuestion({
        taskId: tasks['TUK-3'],
        text: 'Which pages?',
      }),
    );

    await moveByKeys(DOCS, 'ArrowRight');

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH, DOCS]);
    expect(told(backend, task['TUK-3'])).toEqual([
      'Do the work items of TUK-3.',
    ]);
  });

  it('puts a card back, saying why, when the move fails', async () => {
    const {backend} = await openBoard();
    backend.api.tasks.board.moveTask = async () => {
      throw new Error('The database is locked.');
    };

    await moveByKeys(FIX, 'ArrowRight');

    await expect
      .element(card(FIX).getByRole('alert'))
      .toHaveTextContent('The database is locked.');
    expect(cardsIn('To do')).toEqual([FIX, DOCS]);
    expect(cardsIn('In progress')).toEqual([AUTH]);
  });

  it('never moves an approved task', async () => {
    const {backend} = await openBoard();

    await moveByKeys(PLAIN, 'ArrowLeft');

    expect(cardsIn('Done')).toEqual([PLAIN]);
    expect(cardsIn('Review')).toEqual([DIFF]);
    expect(movesAsked(backend)).toEqual([]);
  });
});

describe('approving a task', () => {
  it('asks before a card dropped in Done moves, and leaves it on Not yet', async () => {
    const {backend} = await openBoard();

    await card(DIFF).dropTo(page.getByRole('list', {name: 'Done cards'}));

    await expect
      .element(
        approval('TUK-4').getByText(
          'It moves to Done and its folder is deleted.',
        ),
      )
      .toBeVisible();
    expect(cardsIn('Review')).toEqual([DIFF]);
    await approval('TUK-4').getByRole('button', {name: 'Not yet'}).click();
    await expect.element(approval('TUK-4')).not.toBeInTheDocument();
    expect(cardsIn('Review')).toEqual([DIFF]);
    expect(movesAsked(backend)).toEqual([]);
  });

  it('moves it to Done once you approve, and shows it approved as its agent is through', async () => {
    const {backend, task, column: columns} = await openBoard();

    await moveByKeys(DIFF, 'ArrowRight');
    await approval('TUK-4').getByRole('button', {name: 'Approve'}).click();

    await expect.element(approval('TUK-4')).not.toBeInTheDocument();
    await expect.poll(() => cardsIn('Done')).toEqual([DIFF, PLAIN]);
    expect(movesAsked(backend)).toEqual([
      {taskId: task['TUK-4'], to: columns.done},
    ]);
    backend.approve(task['TUK-4']);
    await pick('Status', 'Approved');
    await expect.poll(() => cardsIn('Done')).toEqual([DIFF, PLAIN]);
  });

  it('says why the workflow refused it, in the dialog, and leaves the card', async () => {
    const {backend, column: columns} = await openBoard();
    backend.refusals.set(columns.done, 'a review comes first');

    await moveByKeys(DIFF, 'ArrowRight');
    await approval('TUK-4').getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(approval('TUK-4').getByRole('alert'))
      .toHaveTextContent('Move to Done refused: a review comes first');
    await approval('TUK-4').getByRole('button', {name: 'Not yet'}).click();
    await expect.poll(() => cardsIn('Review')).toEqual([DIFF]);
  });

  it('keeps a task whose folder still holds something, and asks again before approving it anyway', async () => {
    const {backend, task} = await openBoard(
      async (b, {task: tasks, column: columns}) => {
        await b.api.tasks.board.moveTask({
          taskId: tasks['TUK-4'],
          to: columns.done,
        });
        b.taskSays(tasks['TUK-4'], 'would_lose', {
          message: '2 files are in no commit.',
        });
      },
    );
    const diff = card(DIFF);
    await expect
      .element(diff.getByText('Needs you: 2 files are in no commit.'))
      .toBeVisible();

    await diff.getByRole('button', {name: 'Approve anyway'}).click();
    const dialog = page.getByRole('alertdialog', {
      name: 'Approve TUK-4 anyway?',
    });
    await expect
      .element(dialog.getByText('2 files are in no commit.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([]);
    await dialog.getByRole('button', {name: 'Approve anyway'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([
      {taskId: task['TUK-4']},
    ]);
    await expect
      .element(diff.getByText('Needs you: 2 files are in no commit.'))
      .not.toBeInTheDocument();
    expect(backend.tasks.find(t => t.id === task['TUK-4'])?.approvedAt).toEqual(
      expect.any(Date),
    );
  });
});

describe('stopping and continuing an agent from its card', () => {
  const LOOPED = 'Build stopped: it went round 5 times on its own';

  it('says what stopped it on its card, and continues it there', async () => {
    const {backend, task} = await openBoard((b, seeded) =>
      b.stopLoop(
        seeded.task['TUK-4'],
        b.nodes.find(n => n.type === 'send')!.id,
      ),
    );
    await expect.element(card(DIFF).getByText(LOOPED)).toBeVisible();

    await card(DIFF).getByRole('button', {name: 'Continue Build'}).click();

    await expect.element(card(DIFF).getByText(LOOPED)).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([
      {taskId: task['TUK-4'], agentId: expect.any(String)},
    ]);
    expect(cardsIn('Review')).toEqual([DIFF]);
  });

  it('stops one that runs without opening its page or moving it, and finds it under Paused', async () => {
    const {backend, history, task} = await openBoard();
    const at = history.location.pathname;
    backend.setStatus(
      backend.sessions.find(
        s => s.taskId === task['TUK-1'] && s.agentId !== null,
      )!.id,
      'working',
    );

    await card(AUTH).getByRole('button', {name: 'Stop Build'}).click();

    await expect
      .element(card(AUTH).getByText('Build stopped by you'))
      .toBeVisible();
    expect(history.location.pathname).toBe(at);
    await pick('Status', 'Paused');
    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH]);
    expect(cardsIn('To do')).toEqual([]);
  });
});

/** One of the window bar's filters, named by what it filters and the values picked. */
const filter = (name: string) =>
  bar().getByRole('button', {name: new RegExp(`^${name}`)});

/** Picks values in one of the window bar's filters, then closes it. */
async function pick(name: string, ...options: string[]) {
  await filter(name).click();
  for (const option of options) {
    await page.getByRole('option', {name: option}).click();
  }
  await userEvent.keyboard('{Escape}');
}

describe('filtering the board', () => {
  it('shows only the tasks of the types picked, counting them', async () => {
    await openBoard();

    await pick('Type', 'fix', 'docs');

    await expect.element(bar().getByText('2', {exact: true})).toBeVisible();
    expect(cardsIn('To do')).toEqual([FIX, DOCS]);
    expect(cardsIn('In progress')).toEqual([]);
    expect(cardsIn('Review')).toEqual([]);
    expect(cardsIn('Done')).toEqual([]);
  });

  it('shows only the columns picked', async () => {
    await openBoard();

    await pick('Columns', 'Review', 'Done');

    expect(
      main()
        .getByRole('region')
        .elements()
        .map(r => r.getAttribute('aria-label')),
    ).toEqual(['Review', 'Done']);
  });

  it('shows only the tasks waiting on you, and all again once cleared', async () => {
    await openBoard((b, {task}) =>
      b.api.tasks.questions.askQuestion({
        taskId: task['TUK-3'],
        text: 'Which pages?',
      }),
    );

    await pick('Status', 'Waiting');

    expect(cardsIn('To do')).toEqual([DOCS]);
    expect(cardsIn('In progress')).toEqual([]);
    expect(cardsIn('Review')).toEqual([]);
    expect(cardsIn('Done')).toEqual([]);

    await filter('Status').click();
    await page.getByRole('button', {name: 'Clear filter'}).click();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => cardsIn('To do')).toEqual([FIX, DOCS]);
    expect(cardsIn('In progress')).toEqual([AUTH]);
  });

  it('shows a cancelled task only when Cancelled is picked', async () => {
    await openBoard();
    expect(card(OLD).elements()).toEqual([]);

    await pick('Status', 'Cancelled');

    await expect.poll(() => cardsIn('To do')).toEqual([OLD]);
    expect(cardsIn('Done')).toEqual([]);
  });
});

describe('the board’s workflow', () => {
  const picker = () => page.getByRole('combobox', {name: 'Workflow'});

  /** A second workflow, whose review column is called Check. */
  function seedCheck(b: FakeBackend): string {
    const {workflow, columns} = b.seedWorkflow('Build and review');
    b.columns.find(
      c => c.id === columns.find(x => x.name === 'Review')!.id,
    )!.name = 'Check';
    return workflow.id;
  }

  it('puts every task on the workflow picked, in its column of the same name, or else of the same kind', async () => {
    let other = '';
    const {backend, projectId} = await openBoard((b, {task}) => {
      other = seedCheck(b);
      return b.api.tasks.board.moveTask({taskId: task['TUK-1'], to: 'To do'});
    });
    await expect.element(picker()).toHaveTextContent('Default');

    await picker().click();
    await page.getByRole('option', {name: 'Build and review'}).click();

    await expect.element(column('Check')).toBeVisible();
    await expect.element(picker()).toHaveTextContent('Build and review');
    expect(callsTo(backend, 'tasks.board.useWorkflow')).toEqual([
      {projectId, workflowId: other},
    ]);
    await expect.poll(() => cardsIn('To do')).toEqual([AUTH, FIX, DOCS]);
    // It has no Review, so what was there goes to its first started column.
    expect(cardsIn('In progress')).toEqual([DIFF]);
    expect(cardsIn('Check')).toEqual([]);
    expect(cardsIn('Done')).toEqual([PLAIN]);
  });

  it('says why it can’t change while an agent works, and stays on the one it has', async () => {
    await openBoard(b => {
      seedCheck(b);
    });

    await picker().click();
    await page.getByRole('option', {name: 'Build and review'}).click();

    await expect
      .element(
        page.getByText(
          "The project can't change its workflow while agents work on TUK-1. Stop them first.",
        ),
      )
      .toBeVisible();
    await expect.element(picker()).toHaveTextContent('Default');
    await expect.element(column('Review')).toBeVisible();
  });

  it('asks for one when the project has none, then shows its board', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b, 'tukod');
      b.projects.find(p => p.id === projectId)!.workflowId = null;
      return `/projects/${projectId}/tasks`;
    });
    await expect
      .element(main().getByRole('heading', {name: 'No workflow yet'}))
      .toBeVisible();
    await expect
      .element(
        main().getByText('The board’s columns come from a workflow. Pick one.'),
      )
      .toBeVisible();

    await picker().click();
    await page.getByRole('option', {name: 'Default'}).click();

    await expect.element(column('To do')).toBeVisible();
    await expect
      .element(main().getByRole('heading', {name: 'No workflow yet'}))
      .not.toBeInTheDocument();
  });
});

describe('an empty board', () => {
  it('says there are no tasks yet in the first column, with the way to add one', async () => {
    await renderApp('/', b => withProject(b));
    const todo = column('To do');

    await expect
      .element(todo.getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect
      .element(
        todo.getByText(
          'Add one, or ask Claude in the chat to plan it with you.',
        ),
      )
      .toBeVisible();
    await expect.element(bar().getByText('0', {exact: true})).toBeVisible();
    expect(main().getByText('No tasks yet').elements()).toHaveLength(1);

    await todo.getByRole('button', {name: 'New task'}).click();

    await expect.element(newTask()).toBeVisible();
  });
});

describe('the New task dialog', () => {
  it('adds a task from the first column’s foot, and its card comes in there', async () => {
    const {backend, history, projectId} = await openBoard();
    expect(
      column('In progress').getByRole('button', {name: 'New task'}).elements(),
    ).toEqual([]);

    await column('To do').getByRole('button', {name: 'New task'}).click();
    await expect
      .element(newTask().getByText('It becomes TUK-7, in its own worktree.'))
      .toBeVisible();
    await expect
      .element(newTask().getByRole('button', {name: 'Add task'}))
      .toBeDisabled();
    await expect
      .element(newTask().getByRole('radio', {name: 'feat'}))
      .toBeChecked();
    // Its workflow is the project's: there is none to pick.
    expect(newTask().getByRole('combobox').elements()).toEqual([]);

    await newTask().getByLabelText('Title').fill('Sign out from every device');
    await newTask().getByRole('radio', {name: 'fix'}).click();
    await newTask()
      .getByLabelText('Goal')
      .fill('  People can end every session they have, from any device. ');
    await newTask().getByLabelText('Scope').fill('Web sessions only');
    await newTask().getByRole('button', {name: 'Add task'}).click();

    await expect.element(newTask()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.createTask')).toEqual([
      {
        projectId,
        title: 'Sign out from every device',
        type: 'fix',
        goal: 'People can end every session they have, from any device.',
        scope: 'Web sessions only',
      },
    ]);
    expect(history.location.pathname).toBe(`/projects/${projectId}/tasks`);
    await expect
      .poll(() => cardsIn('To do'))
      .toEqual([FIX, DOCS, 'TUK-7 Sign out from every device']);
  });

  it('opens the new task’s page when it is added from another page, with Enter', async () => {
    let projectId = '';
    const {backend, history} = await renderAppAfter(async b => {
      projectId = withProject(b, 'tukod').projectId;
      return `/projects/${projectId}/overview`;
    });

    await sidebar().getByRole('button', {name: 'New task'}).click();
    await newTask().getByLabelText('Title').fill('Google auth');
    await userEvent.keyboard('{Enter}');

    await expect.element(newTask()).not.toBeInTheDocument();
    const [task] = backend.tasks;
    expect(task).toMatchObject({title: 'Google auth', type: 'feat'});
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${task!.id}`);
    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
  });

  it('says why the task can’t be made, and keeps the dialog open with what was typed', async () => {
    const {backend} = await renderApp('/', b => {
      b.addRepo('W:\\work\\fresh', []);
      b.addProject({
        name: 'fresh',
        path: 'W:\\work\\fresh',
        baseBranch: 'main',
      });
    });

    await sidebar('fresh').getByRole('button', {name: 'New task'}).click();
    await newTask().getByLabelText('Title').fill('First commit');
    await newTask().getByRole('button', {name: 'Add task'}).click();

    await expect
      .element(newTask().getByRole('alert'))
      .toHaveTextContent(
        'There is no branch "main" to make the task\'s worktree from. A new repo has none until its first commit.',
      );
    await expect
      .element(newTask().getByLabelText('Title'))
      .toHaveValue('First commit');
    expect(backend.tasks).toEqual([]);
  });

  it('closes on Esc, adding nothing, and opens empty again', async () => {
    const {backend} = await renderApp('/', b => withProject(b, 'tukod'));

    await sidebar().getByRole('button', {name: 'New task'}).click();
    await newTask().getByLabelText('Title').fill('Half a thought');
    await userEvent.keyboard('{Escape}');

    await expect.element(newTask()).not.toBeInTheDocument();
    await sidebar().getByRole('button', {name: 'New task'}).click();
    await expect.element(newTask().getByLabelText('Title')).toHaveValue('');
    expect(backend.tasks).toEqual([]);
    expect(callsTo(backend, 'tasks.createTask')).toEqual([]);
  });
});

describe('a card’s menu', () => {
  const item = (name: string | RegExp) => page.getByRole('menuitem', {name});
  const openMenu = async (name: string) => {
    await card(name).click({button: 'right'});
    await expect.element(page.getByRole('menu')).toBeVisible();
  };
  const moveTo = async (name: string, to: string) => {
    await openMenu(name);
    await item('Move to').hover();
    await item(to).click();
  };

  it('stops the card’s agent, then has it go on', async () => {
    const {backend, task, buildId} = await openBoard();
    const which = {taskId: task['TUK-1'], agentId: buildId};
    backend.setStatus(
      backend.sessions.find(
        s => s.taskId === task['TUK-1'] && s.agentId !== null,
      )!.id,
      'working',
    );

    await openMenu(AUTH);
    await item(/^Build running/).click();
    await expect
      .poll(() => callsTo(backend, 'tasks.board.stopAgent'))
      .toEqual([which]);
    await expect
      .element(card(AUTH).getByRole('button', {name: 'Continue Build'}))
      .toBeVisible();
    await openMenu(AUTH);
    await item('Build stopped by you').click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.continueAgent'))
      .toEqual([which]);
  });

  it('moves the card, saying why when the workflow refuses it', async () => {
    const {backend, column: columns} = await openBoard();
    backend.refusals.set(columns.review, 'a plan comes first');

    await moveTo(FIX, 'Review');
    await expect
      .element(
        card(FIX).getByText(/Move to Review refused: a plan comes first/),
      )
      .toBeVisible();
    await moveTo(FIX, 'In progress');

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH, FIX]);
  });

  it('asks before it moves the card to a done column', async () => {
    const {backend} = await openBoard();

    await moveTo(DIFF, 'Done');

    await expect.element(approval('TUK-4')).toBeVisible();
    expect(movesAsked(backend)).toEqual([]);
  });

  it('opens the ticket with its editor open', async () => {
    const {history, projectId, task} = await openBoard();

    await openMenu(FIX);
    await item('Edit task').click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${task['TUK-2']}`);
    await expect
      .element(main().getByRole('textbox', {name: 'Title'}))
      .toHaveValue('Stop runs outliving the board');
  });
});
