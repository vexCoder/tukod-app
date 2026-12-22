import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithTask,
} from '../../testing/seed';
import {TaskProperties} from './TaskProperties';

beforeEach(async () => {
  await page.viewport(1280, 900);
});

/** TUK-1's properties, in To do, once `more` has happened to it. */
async function openProperties(
  more?: (b: FakeBackend, seeded: Seeded) => unknown,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({task, card, board}) => (
          <ReadOnly value={lockedBy(task)}>
            <TaskProperties task={card} board={board} />
          </ReadOnly>
        )}
      </WithTask>
    );
  });
  await expect.element(property('Status')).toBeVisible();
  return {...mounted, ...seeded};
}

/** The property of that name, with its name above what it is. */
const property = (name: string) =>
  page.getByRole('complementary', {name: 'Properties'}).getByRole('region', {
    name,
    exact: true,
  });
/** What the property says under its name. */
const says = (name: string) => () =>
  property(name).element().textContent.slice(name.length);
/** The columns it can be moved to, in order. */
const ways = () =>
  property('Move to')
    .getByRole('button')
    .elements()
    .map(way => way.textContent);
const moveTo = (column: string) =>
  property('Move to').getByRole('button', {name: column, exact: true});
const moves = (backend: FakeBackend) =>
  callsTo(backend, 'tasks.board.moveTask');
/** What the task's agents were told, in order. */
const told = (backend: FakeBackend) =>
  backend.events
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
const approval = () => page.getByRole('alertdialog', {name: 'Approve TUK-1?'});

describe('TaskProperties', () => {
  describe('Status', () => {
    it('says its column, and that nothing runs', async () => {
      await openProperties();

      expect(says('Status')()).toBe('To do· Nothing runs now');
      expect(
        property('Status')
          .element()
          .querySelector('[data-color]')
          ?.getAttribute('data-color'),
      ).toBe('gray');
    });

    it('says who does which work item', async () => {
      await openProperties(async (b, seeded) => {
        await addItem(b, seeded, 'Users table');
        b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
        b.setStatus(b.startItem(seeded.taskId, 1).id, 'working');
      });

      await expect
        .element(property('Status').getByText('· Build is doing W1'))
        .toBeVisible();
    });

    it('says it waits for your answer', async () => {
      await openProperties((b, {taskId}) =>
        b.api.tasks.questions.askQuestion({taskId, text: 'Which port?'}),
      );

      await expect
        .element(property('Status').getByText('· Waits for your answer'))
        .toBeVisible();
    });

    it('says when it is in no column', async () => {
      await openProperties((b, {taskId}) =>
        b.changeTask(taskId, {columnId: null}),
      );

      expect(says('Status')()).toBe('In no column· Nothing runs now');
      expect(ways()).toEqual(['To do', 'In progress', 'Review', 'Done']);
    });
  });

  describe('Move to', () => {
    it('offers every column but the one it is in', async () => {
      await openProperties((b, {taskId, column}) =>
        b.changeTask(taskId, {columnId: column.review}),
      );

      expect(ways()).toEqual(['To do', 'In progress', 'Done']);
    });

    it('moves it at once, and says where it is now', async () => {
      const {backend, taskId, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table', {status: 'done'}),
      );

      await moveTo('Review').click();

      await expect.poll(ways).toEqual(['To do', 'In progress', 'Done']);
      expect(moves(backend)).toEqual([{taskId, to: column.review}]);
      await expect
        .element(property('Status').getByText('Review'))
        .toBeVisible();
      expect(page.getByRole('alertdialog').elements()).toEqual([]);
    });

    it('starts it by moving it to In progress: Build is told to do its work items', async () => {
      const {backend, taskId, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table'),
      );

      await moveTo('In progress').click();

      await expect
        .poll(() => told(backend))
        .toEqual(['Do the work items of TUK-1.']);
      // None is on until Build turns it on.
      expect(backend.workItems[0]!.status).toBe('todo');
      expect(moves(backend)).toEqual([{taskId, to: column.doing}]);
      await expect
        .element(property('Status').getByText('In progress'))
        .toBeVisible();
    });

    it('starts it with no work items and a question unanswered too: nothing checks that it is ready', async () => {
      const {backend, taskId, column} = await openProperties((b, seeded) =>
        b.api.tasks.questions.askQuestion({
          taskId: seeded.taskId,
          text: 'Which port?',
        }),
      );

      await moveTo('In progress').click();

      await expect.poll(ways).toEqual(['To do', 'Review', 'Done']);
      expect(moves(backend)).toEqual([{taskId, to: column.doing}]);
      expect(told(backend)).toEqual(['Do the work items of TUK-1.']);
      expect(property('Move to').getByRole('alert').elements()).toEqual([]);
    });

    it('stays out of Review while work items are left, and says which', async () => {
      const {backend, taskId, column} = await openProperties(
        async (b, seeded) => {
          await addItem(b, seeded, 'Users table', {status: 'done'});
          await addItem(b, seeded, 'Mobile layout');
          await addItem(b, seeded, 'Login');
        },
      );

      await moveTo('Review').click();

      await expect
        .element(property('Move to').getByRole('alert'))
        .toHaveTextContent(
          'Move to Review refused: Finish first: W2 Mobile layout, W3 Login',
        );
      expect(moves(backend)).toEqual([{taskId, to: column.review}]);
      expect(ways()).toEqual(['In progress', 'Review', 'Done']);
      await expect.element(property('Status').getByText('To do')).toBeVisible();
    });

    it('stays out of Review with no work items at all', async () => {
      await openProperties();

      await moveTo('Review').click();

      await expect
        .element(property('Move to').getByRole('alert'))
        .toHaveTextContent(
          'Move to Review refused: Finish first: its work items (it has none yet)',
        );
      expect(ways()).toEqual(['In progress', 'Review', 'Done']);
    });

    it('forgets why it was refused at the next move', async () => {
      await openProperties();
      await moveTo('Review').click();
      await expect
        .element(property('Move to').getByRole('alert'))
        .toBeVisible();

      await moveTo('In progress').click();

      await expect
        .element(property('Move to').getByRole('alert'))
        .not.toBeInTheDocument();
    });

    it('says why a move failed, and leaves it where it was', async () => {
      const {backend, column} = await openProperties();
      // The workflow lost the column meanwhile, before this page hears.
      backend.columns.splice(
        backend.columns.findIndex(c => c.id === column.review),
        1,
      );

      await moveTo('Review').click();

      await expect
        .element(property('Move to').getByRole('alert'))
        .toHaveTextContent(
          `The board has no column "${column.review}". Its columns are: To do, In progress, Done.`,
        );
      await expect.element(property('Status').getByText('To do')).toBeVisible();
    });
  });

  describe('moving it to a done column', () => {
    it('asks first, saying what approving does, and moves nothing on Not yet', async () => {
      const {backend} = await openProperties();

      await moveTo('Done').click();
      await expect
        .element(
          approval().getByText('It moves to Done and its folder is deleted.'),
        )
        .toBeVisible();
      await approval().getByRole('button', {name: 'Not yet'}).click();

      await expect.element(approval()).not.toBeInTheDocument();
      expect(moves(backend)).toEqual([]);
      expect(ways()).toEqual(['In progress', 'Review', 'Done']);
    });

    it('moves it once you agree', async () => {
      const {backend, taskId, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table', {status: 'done'}),
      );

      await moveTo('Done').click();
      await approval().getByRole('button', {name: 'Approve'}).click();

      await expect.element(approval()).not.toBeInTheDocument();
      expect(moves(backend)).toEqual([{taskId, to: column.done}]);
      expect(ways()).toEqual(['To do', 'In progress', 'Review']);
    });

    it('isn’t approved while work items are left: the dialog says which', async () => {
      const {backend, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table'),
      );

      await moveTo('Done').click();
      await approval().getByRole('button', {name: 'Approve'}).click();

      await expect
        .element(approval().getByRole('alert'))
        .toHaveTextContent(
          'Move to Done refused: Finish first: W1 Users table',
        );
      expect(backend.tasks[0]!.columnId).toBe(column.todo);
    });

    it('says why the workflow refused it, in the dialog, which stays', async () => {
      await openProperties((b, {column}) => {
        b.refusals.set(column.done, 'Review it first');
      });

      await moveTo('Done').click();
      await approval().getByRole('button', {name: 'Approve'}).click();

      await expect
        .element(approval().getByRole('alert'))
        .toHaveTextContent('Move to Done refused: Review it first');
      await approval().getByRole('button', {name: 'Not yet'}).click();
      await expect.element(approval()).not.toBeInTheDocument();
      expect(ways()).toEqual(['In progress', 'Review', 'Done']);
    });
  });

  describe('Agents', () => {
    it('isn’t there while no agent has worked on it', async () => {
      await openProperties();

      expect(property('Agents').elements()).toEqual([]);
      expect(property('Context').elements()).toEqual([]);
    });

    it('lists the agents that have, in the board’s order, with what each does', async () => {
      await openProperties(async (b, {projectId, taskId}) => {
        const board = (await b.api.tasks.board.getBoard({projectId}))!;
        for (const name of ['Reviewer', 'Tester']) {
          await b.api.workflows.agents.addAgent({
            workflowId: board.workflow.id,
            name,
          });
        }
        const at = new Date(2026, 11, 22, 13, 40);
        const reviewer = b.addAgentSession(taskId, 'Reviewer');
        const build = b.addAgentSession(taskId);
        for (const {id} of [reviewer, build]) {
          b.sessions.find(s => s.id === id)!.createdAt = at;
        }
        b.setStatus(build.id, 'working');
      });

      const list = property('Agents').getByRole('listitem');
      await expect.element(list.first()).toBeVisible();
      expect(list.elements().map(row => row.textContent)).toEqual([
        'Buildworking · its conversation since 13:40',
        'Revieweridle · its conversation since 13:40',
      ]);
      await expect
        .element(list.first().getByRole('img', {name: 'working'}))
        .toBeVisible();
      expect(
        property('Context')
          .getByRole('button', {name: /Claude Code/})
          .elements()
          .map(entry => entry.getAttribute('aria-label')),
      ).toEqual(['Reviewer · Claude Code', 'Build · Claude Code']);
    });

    it('shows each agent’s coding agent’s logo, also once its session was cleared', async () => {
      await openProperties(async (b, {projectId, taskId}) => {
        const board = (await b.api.tasks.board.getBoard({projectId}))!;
        await b.api.workflows.agents.addAgent({
          workflowId: board.workflow.id,
          name: 'Reviewer',
          agent: 'antigravity',
        });
        b.addAgentSession(taskId);
        b.addAgentSession(taskId, 'Reviewer');
        b.clearSession(taskId, 'Reviewer');
      });

      const list = property('Agents').getByRole('listitem');
      await expect.element(list.first()).toBeVisible();
      expect(
        list
          .elements()
          .map(row => [
            row.getAttribute('aria-label'),
            row.querySelector('img')?.dataset['agent'],
          ]),
      ).toEqual([
        ['Build', 'claude-code'],
        ['Reviewer', 'antigravity'],
      ]);
    });
  });

  describe('Folder', () => {
    it('says where its one folder is', async () => {
      await openProperties();

      expect(says('Folder')()).toBe('W:\\worktrees\\TUK\\TUK-1');
    });

    it('says when it isn’t made yet', async () => {
      await openProperties((b, {taskId}) =>
        b.changeTask(taskId, {worktreePath: null}),
      );

      expect(says('Folder')()).toBe('Not made yet');
    });
  });

  it('moves nothing while the task is cancelled', async () => {
    await openProperties((b, {taskId}) => b.api.tasks.cancelTask({id: taskId}));

    expect(says('Status')()).toBe('To do· Cancelled');
    expect(says('Move to')()).toBe('Nothing moves while the task is cancelled');
    expect(ways()).toEqual([]);
    expect(says('Folder')()).toBe('W:\\worktrees\\TUK\\TUK-1');
  });

  it('moves nothing once the task is approved, and says its folder is gone', async () => {
    await openProperties((b, {taskId, column}) => {
      b.changeTask(taskId, {columnId: column.done});
      b.approve(taskId);
    });

    expect(says('Status')()).toBe('Done· Approved');
    expect(says('Move to')()).toBe('Nothing moves once the task is approved');
    expect(ways()).toEqual([]);
    expect(says('Folder')()).toBe('Gone: the task was approved');
  });
});
