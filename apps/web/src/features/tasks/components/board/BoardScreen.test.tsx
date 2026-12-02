import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {BoardScreen} from './BoardScreen';

// Wide enough for the board's columns and the bar's filters.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface Seeded {
  projectId: string;
  taskId: string;
  /** The board's columns by name. */
  column: (name: string) => string;
}

/**
 * linkhq's Google auth, its board copied from Default: W1 Callback route in
 * To do, W3 Auth settings screen in In progress (W2 was removed).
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
  };
  for (const title of ['Callback route', 'Gone soon', 'Auth settings screen']) {
    await b.api.tasks.workItems.addWorkItem({taskId: task.id, title});
  }
  await b.api.tasks.workItems.removeWorkItem({taskId: task.id, number: 2});
  b.changeWorkItem(task.id, 3, {columnId: seeded.column('In progress')});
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
  await expect.element(column('To do')).toBeVisible();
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

  it('names who works each column: the agent the workflow sends to as items come in, else you', async () => {
    await mountBoard();

    await expect
      .element(page.getByRole('heading', {name: 'To do, 1, Needs you'}))
      .toBeVisible();
    await expect
      .element(
        page.getByRole('heading', {name: 'In progress, 1, Build works it'}),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'Done, 0, Build works it'}))
      .toBeVisible();
  });

  it('moves a card to any column, past the next, asking the board to move it there by id', async () => {
    const {backend, taskId, column: columnId} = await mountBoard();

    await moveByKeys('W1 Callback route', 'ArrowRight', 'ArrowRight');

    await expect.poll(() => cardsIn('Done')).toEqual(['W1 Callback route']);
    expect(moves(backend)).toEqual([{taskId, number: 1, to: columnId('Done')}]);
  });

  it('moves a card by dragging it, back as well as on', async () => {
    const {backend, taskId, column: columnId} = await mountBoard();

    await card('W3 Auth settings screen').dropTo(
      page.getByRole('list', {name: 'To do cards'}),
    );

    await expect
      .poll(() => cardsIn('To do'))
      .toEqual(['W1 Callback route', 'W3 Auth settings screen']);
    expect(moves(backend)).toEqual([
      {taskId, number: 3, to: columnId('To do')},
    ]);
  });

  it('asks which columns would refuse a card as it is picked up, and dims those with why, only while it is up', async () => {
    const {backend, taskId} = await mountBoard((b, seeded) => {
      b.refusals.set(seeded.column('In progress'), '3 at a time');
    });

    (
      card('W1 Callback route').getByRole('link').element() as HTMLElement
    ).focus();
    await userEvent.keyboard(' ');

    await expect
      .element(column('In progress').getByText('Won’t take W1: 3 at a time'))
      .toBeVisible();
    expect(
      backend.calls
        .filter(c => c.path === 'tasks.board.moveChecks')
        .map(c => c.input),
    ).toEqual([{taskId, number: 1}]);
    expect(column('In progress').element().hasAttribute('data-refuses')).toBe(
      true,
    );
    expect(column('Done').element().hasAttribute('data-refuses')).toBe(false);
    expect(column('To do').element().hasAttribute('data-refuses')).toBe(false);
    await userEvent.keyboard('{Escape}');

    await expect
      .element(column('In progress').getByText('Won’t take W1: 3 at a time'))
      .not.toBeInTheDocument();
    expect(moves(backend)).toEqual([]);
  });

  it('snaps a refused card back, with why on its line and in a toast that says who refused it (handover §6)', async () => {
    const {
      backend,
      taskId,
      column: columnId,
    } = await mountBoard((b, seeded) => {
      b.refusals.set(
        seeded.column('In progress'),
        'it takes 3 items at a time',
      );
    });

    await moveByKeys('W1 Callback route', 'ArrowRight');

    await expect
      .element(page.getByRole('status').filter({hasText: 'refused by'}))
      .toHaveTextContent(
        'W1 can’t move to In progress: it takes 3 items at a time.refused by Default',
      );
    await expect.poll(() => cardsIn('To do')).toEqual(['W1 Callback route']);
    await expect
      .element(
        card('W1 Callback route').getByText(
          'Move to In progress refused: it takes 3 items at a time',
        ),
      )
      .toBeVisible();
    expect(
      card('W1 Callback route').element().hasAttribute('data-refused'),
    ).toBe(true);
    expect(moves(backend)).toEqual([
      {taskId, number: 1, to: columnId('In progress')},
    ]);
  });

  it('drops the refusal from its card once the card moves on', async () => {
    const {backend, column: columnId} = await mountBoard((b, seeded) => {
      b.refusals.set(seeded.column('In progress'), '3 at a time');
    });

    await moveByKeys('W1 Callback route', 'ArrowRight');
    await expect
      .element(
        card('W1 Callback route').getByText(
          'Move to In progress refused: 3 at a time',
        ),
      )
      .toBeVisible();
    backend.refusals.delete(columnId('In progress'));
    await moveByKeys('W1 Callback route', 'ArrowRight');

    await expect
      .poll(() => cardsIn('In progress'))
      .toContain('W1 Callback route');
    expect(
      card('W1 Callback route')
        .getByText(/refused/)
        .elements(),
    ).toEqual([]);
    expect(
      card('W1 Callback route').element().hasAttribute('data-refused'),
    ).toBe(false);
  });

  it('says why a move failed outright under its card, and puts it back', async () => {
    const {backend} = await mountBoard();
    backend.api.tasks.board.moveWorkItem = async () => {
      throw new Error('The board is busy.');
    };

    await moveByKeys('W1 Callback route', 'ArrowRight');

    await expect
      .element(column('To do').getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    expect(cardsIn('To do')).toEqual(['W1 Callback route']);
  });

  it('shows a loop the workflow stopped on its card, and keeps it going from there', async () => {
    const {backend, taskId} = await mountBoard((b, seeded) => {
      const build = b.agents.find(
        a =>
          a.name === 'Build' &&
          b.workflows.find(w => w.id === a.workflowId)?.taskId ===
            seeded.taskId,
      )!;
      b.changeWorkItem(seeded.taskId, 3, {
        sendCounts: {'node-review': 5},
        heldSend: {
          nodeId: 'node-review',
          agentId: build.id,
          text: 'Fix what the review found.',
          at: '2026-12-02T09:30:00.000Z',
        },
      });
    });
    const held = card('W3 Auth settings screen');

    await expect
      .element(held.getByText('Stopped after 5 rounds'))
      .toBeVisible();
    await held.getByRole('button', {name: 'Keep going'}).click();

    await expect
      .element(held.getByText('Stopped after 5 rounds'))
      .not.toBeInTheDocument();
    expect(
      backend.calls
        .filter(c => c.path === 'tasks.board.keepGoing')
        .map(c => c.input),
    ).toEqual([{taskId, number: 3}]);
    await expect
      .element(held.getByRole('button', {name: 'Keep going'}))
      .not.toBeInTheDocument();
  });

  it('stops a stopped loop from its card', async () => {
    const {backend, taskId} = await mountBoard((b, seeded) => {
      b.changeWorkItem(seeded.taskId, 3, {
        sendCounts: {'node-review': 5},
        heldSend: {
          nodeId: 'node-review',
          agentId: 'agent-gone',
          text: 'Again.',
          at: '2026-12-02T09:30:00.000Z',
        },
      });
    });

    await card('W3 Auth settings screen')
      .getByRole('button', {name: 'Stop here'})
      .click();

    await expect
      .element(
        card('W3 Auth settings screen').getByText('Stopped after 5 rounds'),
      )
      .not.toBeInTheDocument();
    expect(
      backend.calls
        .filter(c => c.path === 'tasks.board.stopHere')
        .map(c => c.input),
    ).toEqual([{taskId, number: 3}]);
  });

  it('moves, starts and adds nothing once the task is approved, under its banner', async () => {
    const {backend} = await mountBoard(async (b, seeded) => {
      await b.api.tasks.approveTask({id: seeded.taskId});
    });

    await expect
      .element(page.getByRole('region', {name: 'Approved'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Start'}))
      .toBeDisabled();
    await moveByKeys('W1 Callback route', 'ArrowRight');

    expect(cardsIn('To do')).toEqual(['W1 Callback route']);
    expect(moves(backend)).toEqual([]);
    expect(
      column('To do').getByRole('button', {name: 'Add work item'}).elements(),
    ).toEqual([]);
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

  it('starts only the work items in To do', async () => {
    const {backend, taskId} = await mountBoard();

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.poll(() => cardsIn('To do')).toEqual([]);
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

    await column('To do').getByRole('button', {name: 'Add work item'}).click();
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

  it('numbers a new card one past the highest, and forgets a refusal once it is given up', async () => {
    const {backend, taskId} = await mountBoard();
    const form = page.getByRole('form', {name: 'New work item'});

    await column('To do').getByRole('button', {name: 'Add work item'}).click();
    await expect.element(form.getByText('Becomes W4')).toBeVisible();
    await form.getByRole('textbox', {name: 'Title'}).fill('Sign-out');
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );
    await form.getByRole('button', {name: 'Add', exact: true}).click();
    await expect
      .element(column('To do').getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await form.getByRole('button', {name: 'Cancel'}).click();
    await column('To do').getByRole('button', {name: 'Add work item'}).click();

    await expect.element(form).toBeVisible();
    expect(alerts()).toEqual([]);
  });
});
