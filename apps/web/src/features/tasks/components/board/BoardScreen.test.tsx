import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {useDialogs} from '@/stores/dialogs';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {BoardScreen} from './BoardScreen';

// Wide enough for the board's columns and the bar's filters.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/**
 * tukod's board on Default: TUK-1 Google auth, with a work item, in To do,
 * and TUK-2 Sign-out, with one done, in Review; changed as `more` says.
 */
async function mountBoard(
  more?: (
    b: FakeBackend,
    seeded: Seeded & {signOutId: string},
  ) => void | Promise<void>,
) {
  let seeded!: Seeded & {signOutId: string};
  const mounted = await renderComponent(async b => {
    const first = await seedTask(b);
    await addItem(b, first, 'Google OAuth client');
    const {id: signOutId} = await b.api.tasks.createTask({
      projectId: first.projectId,
      title: 'Sign-out',
      type: 'fix',
    });
    await addItem(b, {taskId: signOutId}, 'Clear the keychain', {
      status: 'done',
    });
    b.changeTask(signOutId, {columnId: first.column.review});
    seeded = {...first, signOutId};
    await more?.(b, seeded);
    return <BoardScreen projectId={seeded.projectId} />;
  });
  await expect.element(column('To do')).toBeVisible();
  return {...mounted, ...seeded};
}

const AUTH = 'TUK-1 Google auth';
const SIGN_OUT = 'TUK-2 Sign-out';
const bar = () => page.getByRole('banner', {name: 'Window bar'});
/** How many cards the window bar counts. */
const count = () => /^Board(\d+)/.exec(bar().element().textContent)?.[1];
const column = (name: string) => page.getByRole('region', {name});
const card = (name: string) => page.getByRole('article', {name});
const cardsIn = (name: string) =>
  column(name)
    .getByRole('article')
    .elements()
    .map(c => c.getAttribute('aria-label'));
const heads = () =>
  page
    .getByRole('heading', {level: 2})
    .elements()
    .map(h => h.getAttribute('aria-label'));
const approval = (key: string) =>
  page.getByRole('alertdialog', {name: `Approve ${key}?`});
const picker = () => page.getByRole('combobox', {name: 'Workflow'});

/** Picks a card up with Space, moves it with the arrows, and drops it. */
async function moveByKeys(name: string, ...arrows: string[]) {
  (card(name).getByRole('link').element() as HTMLElement).focus();
  await userEvent.keyboard(' ');
  for (const arrow of arrows) await userEvent.keyboard(`{${arrow}}`);
  await userEvent.keyboard(' ');
}

const moves = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.board.moveTask');

/** What the task's agents were told, in order. */
const told = (backend: FakeBackend) =>
  backend.events
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);

describe('BoardScreen', () => {
  it('shows the project’s tasks in its workflow’s columns, which name no agent', async () => {
    await mountBoard();

    expect(heads()).toEqual([
      'To do, 1',
      'In progress, 0',
      'Review, 1',
      'Done, 0',
    ]);
    expect(cardsIn('To do')).toEqual([AUTH]);
    expect(cardsIn('Review')).toEqual([SIGN_OUT]);
    await expect.poll(count).toBe('2');
  });

  it('starts a task by moving it to In progress, with no Start button: Build is told to do its work items', async () => {
    const {backend, taskId, column: ids} = await mountBoard();
    expect(page.getByRole('button', {name: 'Start'}).elements()).toEqual([]);

    await moveByKeys(AUTH, 'ArrowRight');

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH]);
    expect(moves(backend)).toEqual([{taskId, to: ids.doing}]);
    expect(told(backend)).toEqual(['Do the work items of TUK-1.']);
    // None is on until Build turns it on.
    expect(backend.workItems[0]!.status).toBe('todo');
  });

  it('starts a task with no work items and an unanswered question too: nothing checks that it is ready', async () => {
    const {backend} = await mountBoard(async (b, seeded) => {
      b.workItems.splice(0, 1);
      await b.api.tasks.questions.askQuestion({
        taskId: seeded.taskId,
        text: 'Which scopes?',
      });
    });

    await moveByKeys(AUTH, 'ArrowRight');

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH]);
    expect(told(backend)).toEqual(['Do the work items of TUK-1.']);
  });

  it('stops a task by dragging it back to To do', async () => {
    const {
      backend,
      taskId,
      column: ids,
    } = await mountBoard((b, seeded) => {
      b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
      b.setStatus(b.startItem(seeded.taskId, 1).id, 'working');
    });
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'working');

    await card(AUTH).dropTo(page.getByRole('list', {name: 'To do cards'}));

    await expect.poll(() => cardsIn('To do')).toEqual([AUTH]);
    expect(moves(backend)).toEqual([{taskId, to: ids.todo}]);
    await expect.element(card(AUTH)).toHaveAttribute('data-state', 'idle');
    expect(backend.workItems[0]!.status).toBe('todo');
  });

  it('follows a card an agent moves', async () => {
    const {backend, taskId, column: ids} = await mountBoard();

    backend.changeTask(taskId, {columnId: ids.review});

    await expect.poll(() => cardsIn('Review')).toEqual([AUTH, SIGN_OUT]);
    expect(cardsIn('To do')).toEqual([]);
  });

  it('asks which columns would refuse a card as it is picked up, and dims those with why, only while it is up', async () => {
    const {backend, taskId} = await mountBoard();

    (card(AUTH).getByRole('link').element() as HTMLElement).focus();
    await userEvent.keyboard(' ');
    const chip = column('Review').getByText(
      'Won’t take TUK-1: Finish first: W1 Google OAuth client',
    );

    await expect.element(chip).toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveChecks')).toEqual([{taskId}]);
    expect(
      ['To do', 'In progress', 'Review', 'Done'].filter(name =>
        column(name).element().hasAttribute('data-refuses'),
      ),
    ).toEqual(['Review', 'Done']);
    await userEvent.keyboard('{Escape}');

    await expect.element(chip).not.toBeInTheDocument();
    expect(moves(backend)).toEqual([]);
  });

  it('keeps a task with work left out of Review, with what is left on its line and in a toast that says who refused it', async () => {
    const {backend, taskId, column: ids} = await mountBoard();

    await moveByKeys(AUTH, 'ArrowRight', 'ArrowRight');

    await expect
      .element(page.getByRole('status').filter({hasText: 'refused by'}))
      .toHaveTextContent(
        'TUK-1 can’t move to Review: Finish first: W1 Google OAuth client.refused by Default',
      );
    await expect.poll(() => cardsIn('To do')).toEqual([AUTH]);
    await expect
      .element(
        card(AUTH).getByText(
          'Move to Review refused: Finish first: W1 Google OAuth client',
        ),
      )
      .toBeVisible();
    await expect.element(card(AUTH)).toHaveAttribute('data-refused', '');
    expect(moves(backend)).toEqual([{taskId, to: ids.review}]);
  });

  it('drops the refusal from its card once the card moves on', async () => {
    const {backend, column: ids} = await mountBoard((b, seeded) => {
      b.refusals.set(seeded.column.doing, '3 at a time');
    });
    await moveByKeys(AUTH, 'ArrowRight');
    await expect
      .element(card(AUTH).getByText('Move to In progress refused: 3 at a time'))
      .toBeVisible();

    backend.refusals.delete(ids.doing);
    await moveByKeys(AUTH, 'ArrowRight');

    await expect.poll(() => cardsIn('In progress')).toEqual([AUTH]);
    await expect.element(card(AUTH)).not.toHaveAttribute('data-refused');
    await expect
      .element(card(AUTH).getByText(/refused/))
      .not.toBeInTheDocument();
  });

  it('says why a move failed outright under its card, and puts it back', async () => {
    const {backend} = await mountBoard();
    backend.api.tasks.board.moveTask = async () => {
      throw new Error('The board is busy.');
    };

    await moveByKeys(AUTH, 'ArrowRight');

    await expect
      .element(card(AUTH).getByRole('alert'))
      .toHaveTextContent('The board is busy.');
    expect(cardsIn('To do')).toEqual([AUTH]);
  });

  it('asks before a card moves to Done, which approves it, and leaves it on Not yet', async () => {
    const {backend, signOutId, column: ids} = await mountBoard();

    await moveByKeys(SIGN_OUT, 'ArrowRight');
    await expect
      .element(
        approval('TUK-2').getByText(
          'It moves to Done and its folder is deleted.',
        ),
      )
      .toBeVisible();
    await approval('TUK-2').getByRole('button', {name: 'Not yet'}).click();
    await expect.element(approval('TUK-2')).not.toBeInTheDocument();
    expect(cardsIn('Review')).toEqual([SIGN_OUT]);
    expect(moves(backend)).toEqual([]);

    await moveByKeys(SIGN_OUT, 'ArrowRight');
    await approval('TUK-2').getByRole('button', {name: 'Approve'}).click();

    await expect.poll(() => cardsIn('Done')).toEqual([SIGN_OUT]);
    expect(moves(backend)).toEqual([{taskId: signOutId, to: ids.done}]);
    await expect.element(approval('TUK-2')).not.toBeInTheDocument();
  });

  it('says in the asking why the workflow refused to approve it', async () => {
    await mountBoard((b, seeded) => {
      b.refusals.set(seeded.column.done, 'its tests must pass');
    });

    await moveByKeys(SIGN_OUT, 'ArrowRight');
    await approval('TUK-2').getByRole('button', {name: 'Approve'}).click();

    await expect
      .element(approval('TUK-2').getByRole('alert'))
      .toHaveTextContent('Move to Done refused: its tests must pass');
    expect(cardsIn('Review')).toEqual([SIGN_OUT]);
  });

  it('keeps an approved task’s card in Done, where it can’t be moved', async () => {
    const {backend} = await mountBoard((b, {signOutId, column: ids}) => {
      b.changeTask(signOutId, {columnId: ids.done});
      b.approve(signOutId);
    });

    await moveByKeys(SIGN_OUT, 'ArrowLeft');

    expect(cardsIn('Done')).toEqual([SIGN_OUT]);
    expect(moves(backend)).toEqual([]);
  });

  it('leaves cancelled tasks off until the Status filter asks for them', async () => {
    await mountBoard(async (b, {signOutId}) => {
      await b.api.tasks.cancelTask({id: signOutId});
    });
    expect(card(SIGN_OUT).elements()).toEqual([]);
    await expect.poll(count).toBe('1');

    await bar()
      .getByRole('button', {name: /^Status/})
      .click();
    await page.getByRole('option', {name: /^Cancelled/}).click();

    await expect.element(card(SIGN_OUT)).toBeVisible();
    expect(card(AUTH).elements()).toEqual([]);
  });

  it('shows only the columns and types the filters pick, counting the cards left', async () => {
    await mountBoard();

    await bar().getByRole('button', {name: /^Type/}).click();
    await page.getByRole('option', {name: /^fix/}).click();
    await userEvent.keyboard('{Escape}');
    await bar()
      .getByRole('button', {name: /^Columns/})
      .click();
    await page.getByRole('option', {name: /^Review/}).click();
    await userEvent.keyboard('{Escape}');

    await expect.poll(heads).toEqual(['Review, 1']);
    expect(cardsIn('Review')).toEqual([SIGN_OUT]);
    await expect.poll(count).toBe('1');
  });

  it('adds a task from under the first column’s cards, and nowhere else', async () => {
    const {projectId} = await mountBoard();
    const add = page.getByRole('button', {name: 'New task'});
    expect(add.elements()).toHaveLength(1);

    await column('To do').getByRole('button', {name: 'New task'}).click();

    expect(useDialogs.getState().newTaskFor).toBe(projectId);
  });

  it('shows the way to a first task while the project has none', async () => {
    let projectId = '';
    await renderComponent(b => {
      ({projectId} = withProject(b, 'tukod'));
      return <BoardScreen projectId={projectId} />;
    });

    await expect
      .element(column('To do').getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    const add = page.getByRole('button', {name: 'New task'});
    expect(add.elements()).toHaveLength(1);
    await add.click();

    expect(useDialogs.getState().newTaskFor).toBe(projectId);
  });

  it('shows a new task’s card as it is made', async () => {
    const {backend, projectId} = await mountBoard();

    await backend.api.tasks.createTask({
      projectId,
      title: 'Settings page',
      type: 'feat',
    });

    await expect
      .poll(() => cardsIn('To do'))
      .toEqual([AUTH, 'TUK-3 Settings page']);
  });

  it('moves its tasks to another workflow’s columns once that is picked', async () => {
    const {backend, projectId} = await mountBoard(b => {
      const {columns} = b.seedWorkflow('Two agents');
      b.columns.find(c => c.id === columns[2]!.id)!.name = 'Checking';
    });
    await expect.element(picker()).toHaveTextContent('Default');

    await picker().click();
    await page.getByRole('option', {name: 'Two agents'}).click();

    // Review has no namesake, so its card goes to the first started column.
    await expect
      .poll(heads)
      .toEqual(['To do, 1', 'In progress, 1', 'Checking, 0', 'Done, 0']);
    expect(cardsIn('In progress')).toEqual([SIGN_OUT]);
    await expect.element(picker()).toHaveTextContent('Two agents');
    expect(callsTo(backend, 'tasks.board.useWorkflow')).toEqual([
      {projectId, workflowId: backend.workflows[1]!.id},
    ]);
  });

  it('says why the workflow can’t change while agents work', async () => {
    await mountBoard((b, seeded) => {
      b.seedWorkflow('Two agents');
      b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
      b.startItem(seeded.taskId, 1);
    });

    await picker().click();
    await page.getByRole('option', {name: 'Two agents'}).click();

    await expect
      .element(
        page.getByText(
          "The project can't change its workflow while agents work on TUK-1. Stop them first.",
        ),
      )
      .toBeVisible();
    await expect.element(picker()).toHaveTextContent('Default');
  });

  it('asks for a workflow while the project has none, and shows its board once picked', async () => {
    await renderComponent(async b => {
      const {projectId} = await seedTask(b);
      b.projects[0]!.workflowId = null;
      return <BoardScreen projectId={projectId} />;
    });
    await expect
      .element(page.getByRole('heading', {name: 'No workflow yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('The board’s columns come from a workflow. Pick one.'),
      )
      .toBeVisible();

    await picker().click();
    await page.getByRole('option', {name: 'Default'}).click();

    await expect.poll(() => cardsIn('To do')).toEqual([AUTH]);
    expect(
      page.getByRole('heading', {name: 'No workflow yet'}).elements(),
    ).toEqual([]);
  });

  it('says why a first workflow couldn’t be picked', async () => {
    await renderComponent(async b => {
      const {projectId} = await seedTask(b);
      b.projects[0]!.workflowId = null;
      b.api.tasks.board.useWorkflow = async () => {
        throw new Error('The board is busy.');
      };
      return <BoardScreen projectId={projectId} />;
    });

    await picker().click();
    await page.getByRole('option', {name: 'Default'}).click();

    await expect.element(page.getByText('The board is busy.')).toBeVisible();
  });
});
