import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {BoardScreen} from './BoardScreen';

// Wide enough for the board's four columns and the bar's filters.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface Seeded {
  projectId: string;
  taskId: string;
  /** The board's columns and transitions by name. */
  column: (name: string) => string;
  transition: (name: string) => string;
}

/**
 * linkhq's Google auth, its board copied from Default: W1 Callback route in
 * Todo, W3 Auth settings screen in Review (W2 was removed).
 */
async function seedBoard(b: FakeBackend): Promise<Seeded> {
  const {projectId} = withProject(b);
  const task = await b.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  const board: Workflow = (await b.api.tasks.board.getBoard({
    taskId: task.id,
  }))!;
  const seeded: Seeded = {
    projectId,
    taskId: task.id,
    column: name => board.columns.find(c => c.name === name)!.id,
    transition: name => board.transitions.find(t => t.name === name)!.id,
  };
  for (const title of ['Callback route', 'Gone soon', 'Auth settings screen']) {
    await b.api.tasks.workItems.addWorkItem({taskId: task.id, title});
  }
  await b.api.tasks.workItems.removeWorkItem({taskId: task.id, number: 2});
  b.changeWorkItem(task.id, 3, {columnId: seeded.column('Review')});
  return seeded;
}

/** The board alone, for the task `seed` makes, changed as `more` says. */
async function mountBoard(
  more?: (b: FakeBackend, seeded: Seeded) => void | Promise<void>,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async backend => {
    seeded = await seedBoard(backend);
    await more?.(backend, seeded);
    return <BoardScreen projectId={seeded.projectId} taskId={seeded.taskId} />;
  });
  await expect.element(column('Todo')).toBeVisible();
  return {...mounted, ...seeded};
}

const column = (name: string) => page.getByRole('region', {name});
const card = (name: string) => page.getByRole('article', {name});
const cardsIn = (name: string) =>
  column(name)
    .getByRole('article')
    .elements()
    .map(c => c.getAttribute('aria-label'));

/** Picks a card up with Space, moves it with the arrows, and drops it. */
async function moveByKeys(name: string, ...arrows: string[]) {
  (card(name).getByRole('link').element() as HTMLElement).focus();
  await userEvent.keyboard(' ');
  for (const arrow of arrows) await userEvent.keyboard(`{${arrow}}`);
  await userEvent.keyboard(' ');
}

/** What the board says in its alerts, leaving out its drag and drop's announcer. */
const alerts = () =>
  page
    .getByRole('alert')
    .elements()
    .filter(alert => !alert.hasAttribute('aria-live'))
    .map(alert => alert.textContent);

const moves = (backend: FakeBackend) =>
  backend.calls
    .filter(c => c.path === 'tasks.board.moveWorkItem')
    .map(c => c.input);

describe('BoardScreen', () => {
  it('says the task is gone when it is', async () => {
    await renderComponent(b => {
      const {projectId} = withProject(b);
      return <BoardScreen projectId={projectId} taskId="gone" />;
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('It was removed, or its link is from somewhere else.'),
      )
      .toBeVisible();
  });

  it('says the task has no board when it has none', async () => {
    await renderComponent(async b => {
      const {projectId, taskId} = await seedBoard(b);
      b.workflows.splice(
        b.workflows.findIndex(w => w.taskId === taskId),
        1,
      );
      return <BoardScreen projectId={projectId} taskId={taskId} />;
    });

    await expect
      .element(page.getByRole('heading', {name: 'This task has no board'}))
      .toBeVisible();
    await expect
      .element(page.getByText('Its board was never made.'))
      .toBeVisible();
  });

  it('says what failed after a move went through', async () => {
    const {backend, column: columnId} = await mountBoard();
    // As the real board answers when an action after the move failed.
    backend.api.tasks.board.moveWorkItem = async ({taskId, number}) => {
      backend.changeWorkItem(taskId, number, {
        columnId: columnId('In progress'),
      });
      return {
        moved: true,
        columnId: columnId('In progress'),
        failure: {
          action: 'run_check',
          message: '`pnpm lint` failed, with exit code 1.',
        },
      };
    };

    await moveByKeys('W1 Callback route', 'ArrowRight');

    await expect
      .element(column('In progress').getByRole('alert'))
      .toHaveTextContent('After Start: `pnpm lint` failed, with exit code 1.');
    expect(cardsIn('In progress')).toEqual(['W1 Callback route']);
  });

  it('drops what refused a move once the next move goes through', async () => {
    const {backend, transition} = await mountBoard(b => {
      b.checkResults.set('pnpm test', {exitCode: 1, output: '1 failed'});
    });
    backend.transitions.find(t => t.id === transition('Approve'))!.before = [
      {type: 'run_check', command: 'pnpm test'},
    ];

    await moveByKeys('W3 Auth settings screen', 'ArrowRight');
    await expect
      .element(column('Review').getByRole('alert'))
      .toHaveTextContent(
        'Approve refused: `pnpm test` failed, with exit code 1.',
      );
    backend.checkResults.delete('pnpm test');
    await moveByKeys('W3 Auth settings screen', 'ArrowRight');

    await expect
      .poll(() => cardsIn('Done'))
      .toEqual(['W3 Auth settings screen']);
    expect(alerts()).toEqual([]);
  });

  it('moves along a transition that asks something only with an answer, sent trimmed', async () => {
    const {backend, taskId, transition} = await mountBoard();

    await moveByKeys('W3 Auth settings screen', 'ArrowLeft');
    const form = page.getByRole('form', {
      name: 'Move W3 along Changes requested',
    });
    const send = form.getByRole('button', {name: 'Changes requested'});
    await form.getByLabelText('What to fix').fill('   ');
    await expect.element(send).toBeDisabled();
    await form.getByLabelText('What to fix').fill('  Keep the provider  ');
    await send.click();

    await expect.element(form).not.toBeInTheDocument();
    expect(moves(backend)).toEqual([
      {
        taskId,
        number: 3,
        transitionId: transition('Changes requested'),
        form: 'Keep the provider',
      },
    ]);
  });

  it('asks afresh, with nothing typed, each time a card is moved along it', async () => {
    await mountBoard();
    const form = page.getByRole('form', {
      name: 'Move W3 along Changes requested',
    });

    await moveByKeys('W3 Auth settings screen', 'ArrowLeft');
    await form.getByLabelText('What to fix').fill('Half a thought');
    await form.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(form).not.toBeInTheDocument();
    await moveByKeys('W3 Auth settings screen', 'ArrowLeft');

    await expect.element(form.getByLabelText('What to fix')).toHaveValue('');
  });

  it('says why nothing started when the board refuses to start', async () => {
    const {backend} = await mountBoard();
    backend.api.tasks.board.startWorkItems = async () => {
      throw new Error('The board is busy.');
    };

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.poll(alerts).toEqual(['The board is busy.']);
  });

  it('says a work item didn’t start when the board gives no reason', async () => {
    const {backend} = await mountBoard();
    backend.api.tasks.board.startWorkItems = async ({numbers}) =>
      numbers.map(number => ({number, started: false, reason: null}));

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.poll(alerts).toEqual(['W1: It didn’t start.']);
  });

  it('starts only the work items in Todo', async () => {
    const {backend, taskId} = await mountBoard();

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.poll(() => cardsIn('Todo')).toEqual([]);
    expect(
      backend.calls.filter(c => c.path === 'tasks.board.startWorkItems'),
    ).toEqual([
      {path: 'tasks.board.startWorkItems', input: {taskId, numbers: [1]}},
    ]);
  });

  it('adds a card in a milestone, serving the goals picked, each shown by its number', async () => {
    const {backend, taskId} = await mountBoard(async (b, {taskId}) => {
      await b.api.tasks.milestones.addMilestone({
        taskId,
        title: 'Sign-in works',
      });
      await b.api.tasks.goals.addGoal({taskId, text: 'People sign in'});
      await b.api.tasks.goals.addGoal({taskId, text: 'Tokens are kept'});
    });
    const form = page.getByRole('form', {name: 'New work item'});

    await column('Todo').getByRole('button', {name: 'Add work item'}).click();
    await form.getByRole('textbox', {name: 'Title'}).fill('Store tokens');
    await form.getByRole('button', {name: 'Milestone: none'}).click();
    await page.getByRole('menuitemradio', {name: 'M1 Sign-in works'}).click();
    await form.getByRole('button', {name: 'Goals: none'}).click();
    await page
      .getByRole('menuitemcheckbox', {name: 'G2 Tokens are kept'})
      .click();
    await userEvent.keyboard('{Escape}');
    await form.getByRole('button', {name: 'Add', exact: true}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(
      backend.calls
        .filter(c => c.path === 'tasks.workItems.addWorkItem')
        .map(c => c.input)
        .at(-1),
    ).toEqual({
      taskId,
      title: 'Store tokens',
      description: '',
      milestone: 1,
      goals: [2],
      tagIds: [],
    });
  });

  it('asks what a transition needs in its field alone, the question its placeholder', async () => {
    await mountBoard();

    await moveByKeys('W3 Auth settings screen', 'ArrowLeft');
    const form = page.getByRole('form', {
      name: 'Move W3 along Changes requested',
    });
    const answer = form.getByRole('textbox', {name: 'What to fix'});

    await expect.element(answer).toHaveAttribute('placeholder', 'What to fix');
    expect(
      answer.element().getBoundingClientRect().top -
        form.element().getBoundingClientRect().top,
    ).toBe(12);
  });

  it('numbers a new card one past the highest, and forgets a refusal once it is given up', async () => {
    const {backend, taskId} = await mountBoard();
    const form = page.getByRole('form', {name: 'New work item'});

    await column('Todo').getByRole('button', {name: 'Add work item'}).click();
    await expect.element(form.getByText('Becomes W4')).toBeVisible();
    await form.getByRole('textbox', {name: 'Title'}).fill('Sign-out');
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );
    await form.getByRole('button', {name: 'Add', exact: true}).click();
    await expect
      .element(column('Todo').getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await form.getByRole('button', {name: 'Cancel'}).click();
    await column('Todo').getByRole('button', {name: 'Add work item'}).click();

    await expect.element(form).toBeVisible();
    expect(alerts()).toEqual([]);
  });
});
