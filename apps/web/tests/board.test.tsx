import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The window as the design draws it, so the bar's filters and cells fit.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** The ids a board's tests use: the project, the task, and its board's columns and transitions. */
interface Seeded {
  projectId: string;
  taskId: string;
  column: Record<'todo' | 'doing' | 'review' | 'done', string>;
  transition: Record<'start' | 'finish' | 'approve' | 'changes', string>;
  tag: Record<string, string>;
}

/**
 * TUK-1, Google auth, as the design's board has it: two work items in Todo,
 * two in progress, one in review and one done, with their tags, milestones
 * and test cases.
 */
async function seedGoogleAuth(
  b: FakeBackend,
  {items = true}: {items?: boolean} = {},
): Promise<Seeded> {
  const {projectId} = withProject(b, 'tukod');
  const task = await b.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  const board = (await b.api.tasks.board.getBoard({taskId: task.id}))!;
  const id = (name: string) => board.columns.find(c => c.name === name)!.id;
  const way = (name: string) =>
    board.transitions.find(t => t.name === name)!.id;
  const seeded: Seeded = {
    projectId,
    taskId: task.id,
    column: {
      todo: id('Todo'),
      doing: id('In progress'),
      review: id('Review'),
      done: id('Done'),
    },
    transition: {
      start: way('Start'),
      finish: way('Finish'),
      approve: way('Approve'),
      changes: way('Changes requested'),
    },
    tag: {},
  };
  for (const name of ['api', 'auth', 'oauth', 'tokens', 'db', 'ui']) {
    seeded.tag[name] = (await b.api.projects.tags.addTag({projectId, name})).id;
  }
  await b.api.tasks.milestones.addMilestone({
    taskId: task.id,
    title: 'Sign-in works',
    description: 'The OAuth client, its callback and the users table',
  });
  await b.api.tasks.milestones.addMilestone({
    taskId: task.id,
    title: 'Sessions survive a restart',
  });
  if (!items) return seeded;

  const add = async (
    title: string,
    description: string,
    tags: string[],
    milestone: number,
    column: keyof Seeded['column'],
  ) => {
    const item = await b.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title,
      description,
      milestone,
      tagIds: tags.map(t => seeded.tag[t]!),
    });
    b.changeWorkItem(task.id, item.number, {columnId: seeded.column[column]});
    return item;
  };
  const tests = async (
    number: number,
    ...statuses: Array<'passed' | 'failed' | 'untested'>
  ) => {
    for (const [at, status] of statuses.entries()) {
      const made = await b.api.tasks.testCases.addTestCase({
        taskId: task.id,
        number,
        text: `Case ${at + 1}`,
      });
      b.testCases.find(t => t.id === made.id)!.status = status;
    }
  };
  await add(
    'Auth settings screen',
    'Pick the provider and see who is signed in',
    ['ui'],
    1,
    'review',
  );
  await add(
    'Users table',
    'The users table and its repository',
    ['db'],
    1,
    'doing',
  );
  await add(
    'Google OAuth client',
    'Consent URL, token swap and refresh; tokens never reach the logs',
    ['api', 'auth', 'oauth', 'tokens'],
    1,
    'doing',
  );
  await add(
    'Callback route and state check',
    'Swap the code, check the state, set the session',
    ['api', 'auth', 'oauth'],
    1,
    'todo',
  );
  await add(
    'Store refresh tokens',
    'In the OS keychain, read back when the app starts',
    ['db'],
    2,
    'todo',
  );
  await add(
    'Spike: pick an OAuth library',
    'Compare openid-client, arctic and rolling our own',
    [],
    1,
    'done',
  );
  await tests(1, 'passed', 'passed', 'passed');
  await tests(2, 'passed', 'untested');
  await tests(3, 'passed', 'passed', 'failed', 'untested');
  await tests(4, 'untested', 'untested', 'untested');
  await tests(5, 'untested', 'untested');
  await tests(6, 'passed');
  return seeded;
}

/** The app on TUK-1's board, seeded as `seed` says. */
async function openBoard(
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
  options?: {items?: boolean},
) {
  let seeded!: Seeded;
  const app = await renderAppAfter(async b => {
    seeded = await seedGoogleAuth(b, options);
    await more?.(b, seeded);
    return `/projects/${seeded.projectId}/tasks/${seeded.taskId}/board`;
  });
  await expect.element(page.getByRole('region', {name: 'Todo'})).toBeVisible();
  return {...app, ...seeded};
}

const column = (name: string) => page.getByRole('region', {name});
const card = (name: string) => page.getByRole('article', {name});
/** The cards in a column, top to bottom. */
const cardsIn = (name: string) =>
  column(name)
    .getByRole('article')
    .elements()
    .map(c => c.getAttribute('aria-label'));

describe('a task’s board', () => {
  it('shows each column with its head, count and who works it, and its cards in order', async () => {
    await openBoard();

    await expect
      .element(page.getByRole('heading', {name: 'Todo, 2, Needs you'}))
      .toBeVisible();
    await expect
      .element(
        page.getByRole('heading', {
          name: 'In progress, 2, Claude Code works it',
        }),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole('heading', {name: 'Review, 1, Claude Code works it'}),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'Done, 1, Needs you'}))
      .toBeVisible();
    expect(cardsIn('Todo')).toEqual([
      'W4 Callback route and state check',
      'W5 Store refresh tokens',
    ]);
    expect(cardsIn('In progress')).toEqual([
      'W2 Users table',
      'W3 Google OAuth client',
    ]);
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    expect(cardsIn('Done')).toEqual(['W6 Spike: pick an OAuth library']);
  });

  it('shows on each card its description, its test cases passed and its tags', async () => {
    await openBoard();
    const w3 = card('W3 Google OAuth client');

    await expect
      .element(
        w3.getByText(
          'Consent URL, token swap and refresh; tokens never reach the logs',
        ),
      )
      .toBeVisible();
    await expect
      .element(w3.getByLabelText('2 of 4 tests passed'))
      .toHaveTextContent('2/4');
    expect(
      w3
        .getByRole('list', {name: 'Tags'})
        .getByRole('listitem')
        .elements()
        .map(t => t.textContent),
    ).toEqual(['api', 'auth', 'oauth', 'tokens']);
    await expect
      .element(
        card('W4 Callback route and state check').getByLabelText(
          '0 of 3 tests passed',
        ),
      )
      .toBeVisible();
  });

  it('counts each card’s test cases from the board’s own list, and again as they change', async () => {
    const {backend, taskId} = await openBoard();
    const w2 = card('W2 Users table');
    await expect
      .element(w2.getByLabelText('1 of 2 tests passed'))
      .toBeVisible();

    await backend.api.tasks.testCases.addTestCase({
      taskId,
      number: 2,
      text: 'Saving a user',
    });

    await expect
      .element(w2.getByLabelText('1 of 3 tests passed'))
      .toBeVisible();
    // The cards ask for no test cases of their own.
    expect(
      backend.calls.filter(c => c.path === 'tasks.testCases.listTestCases'),
    ).toEqual([]);
  });

  it('says on each card what failed, what needs you, or what its agent is doing', async () => {
    await openBoard((b, {taskId}) => {
      const w1 = b.addWorkItemSession(taskId, 1);
      b.agentDoes(w1.id, {
        type: 'event',
        event: 'check_ran',
        data: {
          command: 'pnpm lint',
          folder: 'W:\\worktrees\\TUK-1',
          exitCode: 1,
          timedOut: false,
          output: '89:5  error  Unexpected console statement',
        },
      });
      const w2 = b.addWorkItemSession(taskId, 2);
      b.setStatus(w2.id, 'working');
      b.agentDoes(w2.id, {
        type: 'permission',
        toolCallId: 't9',
        title: 'pnpm db:migrate',
      });
      const w3 = b.addWorkItemSession(taskId, 3);
      b.setStatus(w3.id, 'working');
      b.agentDoes(w3.id, {
        type: 'event',
        event: 'question_asked',
        data: {
          number: 2,
          text: 'Which scopes do we ask for?',
          options: [],
          multiple: false,
        },
      });
      const w4 = b.addWorkItemSession(taskId, 4);
      b.setStatus(w4.id, 'working');
      b.agentDoes(w4.id, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'pnpm test',
          kind: 'execute',
          status: 'in_progress',
          rawInput: {command: 'pnpm test'},
        },
      });
    });
    const w1 = card('W1 Auth settings screen');
    const w2 = card('W2 Users table');
    const w3 = card('W3 Google OAuth client');
    const w4 = card('W4 Callback route and state check');

    await expect
      .element(w1.getByText('Check failed · pnpm lint, exit 1'))
      .toBeVisible();
    await expect.element(w1).toHaveAttribute('data-state', 'failed');
    await expect.element(w2.getByText('Asks to run')).toBeVisible();
    await expect.element(w2.getByText('pnpm db:migrate')).toBeVisible();
    await expect.element(w3.getByText('Q2')).toBeVisible();
    await expect
      .element(w3.getByText('Which scopes do we ask for?'))
      .toBeVisible();
    await expect.element(w3).toHaveAttribute('data-state', 'working');
    await expect.element(w4.getByText('Ran')).toBeVisible();
    await expect.element(w4.getByText('pnpm test')).toBeVisible();
    await expect.element(w4).toHaveAttribute('data-state', 'working');
    await expect
      .element(card('W5 Store refresh tokens'))
      .toHaveAttribute('data-state', 'idle');
  });

  it('counts the lines its agents changed on a card', async () => {
    await openBoard((b, {taskId}) => {
      const w3 = b.addWorkItemSession(taskId, 3);
      b.agentDoes(w3.id, {
        type: 'event',
        event: 'tool_call',
        data: {
          toolCallId: 't1',
          title: 'Edit google-client.ts',
          kind: 'edit',
          status: 'completed',
          content: [
            {
              type: 'diff',
              path: 'W:\\worktrees\\TUK-1\\src\\google-client.ts',
              oldText: "grant_type: 'refresh',",
              newText:
                "grant_type: 'refresh_token',\nrefresh_token: token.refresh,",
            },
          ],
        },
      });
    });

    await expect
      .element(
        card('W3 Google OAuth client').getByLabelText(
          '2 lines added, 1 removed',
        ),
      )
      .toBeVisible();
  });

  it('moves a card its agent’s board moves, as it happens', async () => {
    const {backend, taskId, column: columns} = await openBoard();

    backend.changeWorkItem(taskId, 3, {columnId: columns.review});

    await expect
      .poll(() => cardsIn('Review'))
      .toEqual(['W1 Auth settings screen', 'W3 Google OAuth client']);
    expect(cardsIn('In progress')).toEqual(['W2 Users table']);
  });

  it('opens a work item from its card', async () => {
    const {history, projectId, taskId} = await openBoard();

    await card('W3 Google OAuth client')
      .getByRole('link', {name: 'Google OAuth client'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/items/3`);
  });
});

/** Focuses a card's title, as tabbing to it would. */
function focus(name: string) {
  (card(name).getByRole('link').element() as HTMLElement).focus();
}

/** The inputs the board was asked to move with, in order. */
const movesAsked = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'tasks.board.moveWorkItem')
    .map(c => c.input);

describe('moving a work item', () => {
  it('moves a card along the transition to the column it is dropped in', async () => {
    const {backend, taskId, transition} = await openBoard();

    await card('W4 Callback route and state check').dropTo(
      page.getByRole('list', {name: 'In progress cards'}),
    );

    await expect
      .poll(() => cardsIn('In progress'))
      .toContain('W4 Callback route and state check');
    expect(movesAsked(backend)).toEqual([
      {taskId, number: 4, transitionId: transition.start},
    ]);
    expect(cardsIn('Todo')).toEqual(['W5 Store refresh tokens']);
    await expect
      .element(page.getByRole('heading', {name: 'Todo, 1, Needs you'}))
      .toBeVisible();
    // The task's status follows from its work items: it is asked for again.
    await expect
      .poll(() => {
        const asked = backend.calls.map(c => c.path);
        return (
          asked.lastIndexOf('tasks.getTask') >
          asked.indexOf('tasks.board.moveWorkItem')
        );
      })
      .toBe(true);
  });

  it('leaves a card where it is when dropped where no transition leads', async () => {
    const {backend} = await openBoard();

    await card('W4 Callback route and state check').dropTo(
      page.getByRole('list', {name: 'Done cards'}),
    );

    await expect
      .poll(() => cardsIn('Todo'))
      .toEqual([
        'W4 Callback route and state check',
        'W5 Store refresh tokens',
      ]);
    expect(movesAsked(backend)).toEqual([]);
  });

  it('moves a card with Space and the arrow keys, only into a column a transition leads to', async () => {
    const {backend, taskId, transition} = await openBoard();

    focus('W4 Callback route and state check');
    await userEvent.keyboard(' ');
    // From Todo only Start leads anywhere: In progress, and no further.
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    await expect
      .poll(() => cardsIn('In progress'))
      .toContain('W4 Callback route and state check');
    expect(movesAsked(backend)).toEqual([
      {taskId, number: 4, transitionId: transition.start},
    ]);
  });

  it('asks what a transition needs filled in before moving along it', async () => {
    const {backend, taskId, transition} = await openBoard();

    focus('W1 Auth settings screen');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard(' ');
    const form = page.getByRole('form', {
      name: 'Move W1 along Changes requested',
    });
    await expect
      .element(form.getByText('W1 goes to In progress'))
      .toBeVisible();
    await expect
      .element(form.getByRole('button', {name: 'Changes requested'}))
      .toBeDisabled();
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    await form
      .getByLabelText('What to fix')
      .fill('Keep the provider when the client is stored');
    await form.getByRole('button', {name: 'Changes requested'}).click();

    await expect
      .poll(() => cardsIn('In progress'))
      .toContain('W1 Auth settings screen');
    await expect.element(form).not.toBeInTheDocument();
    expect(movesAsked(backend)).toEqual([
      {
        taskId,
        number: 1,
        transitionId: transition.changes,
        form: 'Keep the provider when the client is stored',
      },
    ]);
  });

  it('moves nothing when what a transition asks is cancelled', async () => {
    const {backend} = await openBoard();

    focus('W1 Auth settings screen');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowLeft}');
    await userEvent.keyboard(' ');
    const form = page.getByRole('form', {
      name: 'Move W1 along Changes requested',
    });
    await form.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    expect(movesAsked(backend)).toEqual([]);
  });

  it('puts a card back, saying why, when a check refuses the move', async () => {
    const {backend} = await openBoard((b, {transition}) => {
      b.transitions.find(t => t.id === transition.approve)!.before = [
        {type: 'run_check', command: 'pnpm test'},
      ];
      b.checkResults.set('pnpm test', {exitCode: 1, output: '1 failed'});
    });

    focus('W1 Auth settings screen');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    await expect
      .element(column('Review').getByRole('alert'))
      .toHaveTextContent(
        'Approve refused: `pnpm test` failed, with exit code 1.',
      );
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    expect(cardsIn('Done')).toEqual(['W6 Spike: pick an OAuth library']);
    // The board logged the check in the work item's story: the card says so.
    const w1 = card('W1 Auth settings screen');
    await expect
      .element(w1.getByText('Check failed · pnpm test, exit 1'))
      .toBeVisible();
    await expect.element(w1).toHaveAttribute('data-state', 'failed');
    expect(movesAsked(backend)).toHaveLength(1);
  });

  it('puts a card back, saying why, when the board refuses the move', async () => {
    const {backend, transition} = await openBoard();
    // Someone removed the transition since the board was shown.
    backend.transitions.splice(
      backend.transitions.findIndex(t => t.id === transition.approve),
      1,
    );

    focus('W1 Auth settings screen');
    await userEvent.keyboard(' ');
    await userEvent.keyboard('{ArrowRight}');
    await userEvent.keyboard(' ');

    await expect
      .element(column('Review').getByRole('alert'))
      .toHaveTextContent(
        `The workflow has no transition "${transition.approve}".`,
      );
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
  });
});

describe('adding a work item', () => {
  it('adds one from Todo’s Add card, with its line, milestone and tags', async () => {
    const {backend, taskId, tag} = await openBoard();

    await column('Todo').getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'New work item'});
    await expect.element(form.getByText('Becomes W7')).toBeVisible();
    await form
      .getByRole('textbox', {name: 'Title'})
      .fill('Sign-out clears the keychain');
    await form
      .getByRole('textbox', {name: 'Description'})
      .fill('A menu item that clears the session');
    await form.getByRole('button', {name: 'Milestone: none'}).click();
    await page
      .getByRole('menuitemradio', {name: 'M2 Sessions survive a restart'})
      .click();
    await form.getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'auth'}).click();
    await form.getByRole('textbox', {name: 'Title'}).click();
    await form.getByRole('button', {name: 'Add', exact: true}).click();

    await expect.element(form).not.toBeInTheDocument();
    await expect
      .element(column('Todo').getByRole('button', {name: 'Add work item'}))
      .toBeVisible();
    expect(cardsIn('Todo')).toEqual([
      'W4 Callback route and state check',
      'W5 Store refresh tokens',
      'W7 Sign-out clears the keychain',
    ]);
    await expect
      .element(
        card('W7 Sign-out clears the keychain').getByText(
          'A menu item that clears the session',
        ),
      )
      .toBeVisible();
    expect(
      backend.calls.find(c => c.path === 'tasks.workItems.addWorkItem')?.input,
    ).toEqual({
      taskId,
      title: 'Sign-out clears the keychain',
      description: 'A menu item that clears the session',
      milestone: 2,
      goals: [],
      tagIds: [tag['auth']],
    });
    expect(backend.workItems.at(-1)).toMatchObject({
      number: 7,
      title: 'Sign-out clears the keychain',
      milestoneId: backend.milestones[1]!.id,
    });
  });

  it('gives up on the new card with Cancel, adding nothing', async () => {
    const {backend} = await openBoard();

    await column('Todo').getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'New work item'});
    await form.getByRole('textbox', {name: 'Title'}).fill('Half a thought');
    await form.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(cardsIn('Todo')).toHaveLength(2);
    expect(
      backend.calls.filter(c => c.path === 'tasks.workItems.addWorkItem'),
    ).toEqual([]);
  });

  it('says why a work item can’t be added, keeping what was typed', async () => {
    const {backend, taskId} = await openBoard();
    await column('Todo').getByRole('button', {name: 'Add work item'}).click();
    const form = page.getByRole('form', {name: 'New work item'});
    await form.getByRole('textbox', {name: 'Title'}).fill('Sign-out');
    // The task is gone by the time it's added.
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );

    await form.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(column('Todo').getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect
      .element(form.getByRole('textbox', {name: 'Title'}))
      .toHaveValue('Sign-out');
  });
});

describe('starting the board', () => {
  it('starts the work items in Todo from the window bar', async () => {
    const {backend, taskId} = await openBoard();

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.poll(() => cardsIn('Todo')).toEqual([]);
    expect(cardsIn('In progress')).toEqual([
      'W2 Users table',
      'W3 Google OAuth client',
      'W4 Callback route and state check',
      'W5 Store refresh tokens',
    ]);
    expect(
      backend.calls.find(c => c.path === 'tasks.board.startWorkItems')?.input,
    ).toEqual({taskId, numbers: [4, 5]});
    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();
  });

  it('says which work items didn’t start, and why', async () => {
    await openBoard((b, {transition}) => {
      b.transitions.find(t => t.id === transition.start)!.formLabel = 'Why now';
    });

    await page.getByRole('button', {name: 'Start'}).click();

    await expect
      .element(page.getByRole('main').getByRole('alert'))
      .toHaveTextContent(
        'W4: "Start" needs "Why now" filled in.W5: "Start" needs "Why now" filled in.',
      );
    expect(cardsIn('Todo')).toHaveLength(2);
  });

  it('has nothing to start once nothing is in Todo', async () => {
    await openBoard((b, {taskId, column: columns}) => {
      b.changeWorkItem(taskId, 4, {columnId: columns.doing});
      b.changeWorkItem(taskId, 5, {columnId: columns.doing});
    });

    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();
  });
});

/** One of the window bar's filters, named by what it filters and the values picked. */
const filter = (name: string) =>
  page.getByRole('button', {name: new RegExp(`^${name}`)});

/** Picks values in one of the window bar's filters, then closes it. */
async function pick(name: string, ...options: RegExp[]) {
  await filter(name).click();
  for (const option of options) {
    await page.getByRole('option', {name: option}).click();
  }
  await userEvent.keyboard('{Escape}');
}

describe('filtering the board', () => {
  it('shows only the cards with any of the tags picked', async () => {
    await openBoard();

    await pick('Tags', /^db/, /^ui/);

    expect(cardsIn('Todo')).toEqual(['W5 Store refresh tokens']);
    expect(cardsIn('In progress')).toEqual(['W2 Users table']);
    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    expect(cardsIn('Done')).toEqual([]);
  });

  it('shows only the columns picked', async () => {
    await openBoard();

    await pick('Columns', /^Review/, /^Done/);

    expect(
      page
        .getByRole('region')
        .elements()
        .map(r => r.getAttribute('aria-label')),
    ).toEqual(['Review', 'Done']);
  });

  it('shows only the cards in the milestone picked', async () => {
    await openBoard();

    await pick('Milestone', /^M2 Sessions survive a restart/);

    expect(cardsIn('Todo')).toEqual(['W5 Store refresh tokens']);
    expect(cardsIn('In progress')).toEqual([]);
    expect(cardsIn('Review')).toEqual([]);
  });

  it('shows only the cards with the status picked, and all again once cleared', async () => {
    await openBoard((b, {taskId}) => {
      const w1 = b.addWorkItemSession(taskId, 1);
      b.agentDoes(w1.id, {
        type: 'event',
        event: 'check_ran',
        data: {command: 'pnpm lint', exitCode: 1, timedOut: false, output: ''},
      });
    });
    await expect
      .element(card('W1 Auth settings screen'))
      .toHaveAttribute('data-state', 'failed');

    await pick('Status', /^Failed/);

    expect(cardsIn('Review')).toEqual(['W1 Auth settings screen']);
    expect(cardsIn('Todo')).toEqual([]);
    expect(cardsIn('In progress')).toEqual([]);

    await filter('Status').click();
    await page.getByRole('button', {name: 'Clear filter'}).click();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => cardsIn('Todo')).toHaveLength(2);
  });
});

describe('an empty board', () => {
  it('says the plan’s work items land in Todo, with the way to the plan, and nothing to start', async () => {
    const {history, projectId, taskId} = await openBoard(undefined, {
      items: false,
    });
    const todo = column('Todo');

    await expect.element(todo.getByText('No work items yet')).toBeVisible();
    await expect
      .element(
        todo.getByText('The plan’s work items land here once you add them.'),
      )
      .toBeVisible();
    expect(
      todo.getByRole('button', {name: 'Add work item'}).elements(),
    ).toHaveLength(0);
    await expect
      .element(
        page.getByRole('heading', {
          name: 'In progress, 0, Claude Code works it',
        }),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();

    await todo.getByRole('link', {name: 'Open the plan'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}/plan`);
  });
});

describe('a card’s context', () => {
  it('warns on the card once its agent’s context passes 85%, and not before', async () => {
    let sessionId = '';
    const {backend} = await openBoard((b, {taskId}) => {
      sessionId = b.addWorkItemSession(taskId, 1).id;
    });
    const usage = (used: number) =>
      backend.agentDoes(sessionId, {
        type: 'event',
        event: 'usage',
        data: {sessionUpdate: 'usage_update', used, size: 1_000_000},
      });
    const warning = () =>
      card('W1 Auth settings screen').getByLabelText(/^Context \d+% used$/);

    usage(840_000);
    await expect.element(card('W1 Auth settings screen')).toBeVisible();
    await expect.element(warning()).not.toBeInTheDocument();
    usage(880_000);

    await expect.element(warning()).toHaveAccessibleName('Context 88% used');
  });
});
