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

describe('TaskProperties', () => {
  describe('Task and type', () => {
    const type = () => property('Type').getByRole('combobox', {name: 'Type'});

    it('says its key and type, and saves another as it is picked', async () => {
      const {backend, taskId} = await openProperties();
      expect(says('Task')()).toBe('TUK-1');
      await expect.element(type()).toHaveTextContent('feat');

      await type().click();
      expect(
        page
          .getByRole('option')
          .elements()
          .map(option => option.textContent),
      ).toEqual(['feat', 'fix', 'chore', 'docs', 'refactor', 'test']);
      await page.getByRole('option', {name: 'fix'}).click();

      await expect.element(type()).toHaveTextContent('fix');
      expect(callsTo(backend, 'tasks.updateTask')).toEqual([
        {id: taskId, type: 'fix'},
      ]);
    });

    it('says Cancelled or Archived beside its key, and its type can’t change', async () => {
      const {backend, taskId} = await openProperties((b, seeded) =>
        b.api.tasks.cancelTask({id: seeded.taskId}),
      );
      expect(says('Task')()).toBe('TUK-1Cancelled');
      expect(says('Type')()).toBe('feat');
      expect(type().elements()).toEqual([]);

      backend.archive(taskId);
      await expect.poll(says('Task')).toBe('TUK-1Archived');
    });
  });

  describe('Status', () => {
    it('says its column, and that it is idle', async () => {
      await openProperties();

      expect(says('Status')()).toBe('To do· Idle');
      expect(
        property('Status')
          .element()
          .querySelector('[data-color]')
          ?.getAttribute('data-color'),
      ).toBe('gray');
    });

    it('says it is working while an agent runs', async () => {
      await openProperties(async (b, seeded) => {
        await addItem(b, seeded, 'Users table');
        b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
        b.setStatus(b.startItem(seeded.taskId, 1).id, 'working');
      });

      await expect
        .element(property('Status').getByText('· Working'))
        .toBeVisible();
    });

    it('says it is waiting while a question waits for your answer', async () => {
      await openProperties((b, {taskId}) =>
        b.api.tasks.questions.askQuestion({taskId, text: 'Which port?'}),
      );

      await expect
        .element(property('Status').getByText('· Waiting'))
        .toBeVisible();
    });

    it('says when it is in no column', async () => {
      await openProperties((b, {taskId}) =>
        b.changeTask(taskId, {columnId: null}),
      );

      expect(says('Status')()).toBe('In no column· Idle');
      expect(ways()).toEqual(['To do', 'In progress', 'Review', 'Done']);
    });
  });

  describe('Env and Files', () => {
    /** An env and a file with a version, besides the project's own. */
    async function more(b: FakeBackend, {projectId}: Seeded) {
      const {envs, files} = b.api.projects;
      const env = await envs.addEnv({projectId, name: 'Local'});
      b.disk.set('W:\\test.key', 'test');
      const file = await files.addFile({projectId, path: 'app.key'});
      const version = await files.addVersion({
        fileId: file.id,
        name: 'Test',
        source: {upload: 'W:\\test.key'},
      });
      return {env, version};
    }
    const pickerOf = (name: string) =>
      page.getByRole('combobox', {name, exact: true});

    it('aren’t there while there is only the project’s own', async () => {
      await openProperties();
      await expect.element(property('Env')).not.toBeInTheDocument();
      await expect.element(property('Files')).not.toBeInTheDocument();
    });

    it('give it another env or version, and say who set it', async () => {
      const {backend, taskId} = await openProperties(async (b, seeded) => {
        const {env} = await more(b, seeded);
        const task = b.tasks.find(t => t.id === seeded.taskId)!;
        Object.assign(task, {
          envId: env.id,
          envBy: {kind: 'agent', name: 'Build'},
        });
      });
      await expect.element(pickerOf('Env')).toHaveTextContent('Local');
      await expect
        .element(property('Env').getByText('set by Build'))
        .toBeVisible();
      await expect.element(pickerOf('app.key')).toHaveTextContent('Default');

      await pickerOf('Env').click();
      await page.getByRole('option', {name: 'Default'}).click();
      await expect
        .element(property('Env').getByText('set by you'))
        .toBeVisible();
      await pickerOf('app.key').click();
      await page.getByRole('option', {name: 'Test'}).click();
      await expect
        .element(property('Files').getByText('set by you'))
        .toBeVisible();

      const [version] = backend.versions;
      expect(callsTo(backend, 'tasks.setFiles')).toEqual([
        {id: taskId, envId: null},
        {
          id: taskId,
          files: [{fileId: version!.fileId, versionId: version!.id}],
        },
      ]);
    });

    it('only say which it has while the task is cancelled', async () => {
      await openProperties(async (b, seeded) => {
        await more(b, seeded);
        await b.api.tasks.cancelTask({id: seeded.taskId});
      });
      expect(says('Env')()).toBe('Default');
      expect(says('Files')()).toBe('app.keyDefault');
      expect(page.getByRole('combobox').elements()).toEqual([]);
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
    it('moves it like to any other, asking nothing', async () => {
      const {backend, taskId, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table', {status: 'done'}),
      );

      await moveTo('Done').click();

      await expect.poll(ways).toEqual(['To do', 'In progress', 'Review']);
      expect(moves(backend)).toEqual([{taskId, to: column.done}]);
      expect(page.getByRole('alertdialog').elements()).toEqual([]);
    });

    it('stays while work items are left, saying which', async () => {
      const {backend, column} = await openProperties((b, seeded) =>
        addItem(b, seeded, 'Users table'),
      );

      await moveTo('Done').click();

      await expect
        .element(property('Move to').getByRole('alert'))
        .toHaveTextContent(
          'Move to Done refused: Finish first: W1 Users table',
        );
      expect(backend.tasks[0]!.columnId).toBe(column.todo);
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
        b.addAgentSession(taskId, 'Reviewer');
        b.setStatus(b.addAgentSession(taskId).id, 'working');
      });

      const list = property('Agents').getByRole('listitem');
      await expect.element(list.first()).toBeVisible();
      expect(list.elements().map(row => row.textContent)).toEqual([
        'Buildrunning',
        'Reviewerstopped',
      ]);
      await expect
        .element(list.first().getByRole('img', {name: 'running'}))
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

  describe('stopping and continuing an agent', () => {
    const build = () =>
      property('Agents').getByRole('listitem', {name: 'Build'});
    const button = (name: string) => build().getByRole('button', {name});
    /** Build at work since a while ago, on what the workflow told it. */
    const works = (b: FakeBackend, {taskId}: Seeded) => {
      const {id} = b.workflowSent(taskId, null, 'Do the work items of TUK-1.');
      b.events.findLast(
        e => e.sessionId === id && e.type === 'prompt',
      )!.createdAt = new Date(Date.now() - 134_000);
      b.setStatus(id, 'working');
    };

    it('counts how long it runs, stops it, then says so and continues it', async () => {
      const {backend, taskId, buildId} = await openProperties(works);
      await expect
        .element(build())
        .toMatchTextContent(/^Buildrunning · 2:1\d$/);
      const before = build().element().textContent;
      await expect
        .poll(() => build().element().textContent, {timeout: 3000})
        .not.toBe(before);

      await button('Stop Build').click();

      await expect.element(build()).toHaveTextContent('Buildstopped by you');
      await expect
        .element(property('Status').getByText('· Paused'))
        .toBeVisible();
      expect(callsTo(backend, 'tasks.board.stopAgent')).toEqual([
        {taskId, agentId: buildId},
      ]);
      expect(button('Stop Build').elements()).toEqual([]);
      await button('Continue Build').click();

      await expect.element(button('Continue Build')).not.toBeInTheDocument();
      expect(told(backend)).toEqual([
        'Do the work items of TUK-1.',
        'Do the work items of TUK-1.',
      ]);
    });

    it('says why it can’t go on', async () => {
      const {backend} = await openProperties((b, seeded) => {
        works(b, seeded);
        return b.api.tasks.board.stopAgent({
          taskId: seeded.taskId,
          agentId: seeded.buildId,
        });
      });
      backend.agents.splice(0);

      await button('Continue Build').click();

      await expect
        .element(property('Agents').getByRole('alert'))
        .toHaveTextContent(
          'The workflow no longer has the agent it was for. Move the task instead.',
        );
    });

    it('has nothing to press for one that is through, or waits for your answer', async () => {
      const {backend, taskId} = await openProperties((b, seeded) => {
        b.addAgentSession(seeded.taskId);
      });
      await expect.element(build()).toHaveTextContent('Buildstopped');
      expect(build().getByRole('button').elements()).toEqual([]);

      const {id} = await backend.api.tasks.questions.askQuestion({
        taskId,
        text: 'Which port?',
      });
      backend.questions.find(q => q.id === id)!.sessionId =
        backend.sessions.find(s => s.agentId !== null)!.id;
      backend.changeTask(taskId, {});

      await expect
        .element(build())
        .toHaveTextContent('Buildstopped · asked you Q1');
      expect(build().getByRole('button').elements()).toEqual([]);
    });

    it('has nothing to press once the task is cancelled', async () => {
      await openProperties(async (b, seeded) => {
        works(b, seeded);
        await b.api.tasks.cancelTask({id: seeded.taskId});
      });

      await expect.element(build()).toBeVisible();
      expect(build().getByRole('button').elements()).toEqual([]);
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

  describe('Work items', () => {
    const lines = () =>
      property('Work items')
        .getByRole('link')
        .elements()
        .map(line => [
          line.querySelector('[role=img]')!.getAttribute('aria-label'),
          line.textContent,
        ]);

    it('isn’t there while the task has none', async () => {
      await openProperties();

      await expect.element(property('Work items')).not.toBeInTheDocument();
    });

    it('lists each on a line that opens it, and how many are done, between the agents and the folder', async () => {
      const {projectId, taskId} = await openProperties(async (b, seeded) => {
        await addItem(b, seeded, 'Google OAuth client', {status: 'done'});
        await addItem(b, seeded, 'Callback route', {status: 'active'});
        await addItem(b, seeded, 'Store refresh tokens');
        b.setStatus(b.addAgentSession(seeded.taskId).id, 'working');
      });

      expect(lines()).toEqual([
        ['Done', 'W1Google OAuth client'],
        ['Being done', 'W2Callback route'],
        ['To do', 'W3Store refresh tokens'],
      ]);
      await expect
        .element(property('Work items').getByText('1 of 3 done'))
        .toBeVisible();
      await expect
        .element(property('Work items').getByRole('link', {name: /W2/}))
        .toHaveAttribute(
          'href',
          expect.stringContaining(
            `/projects/${projectId}/tasks/${taskId}/items/2`,
          ),
        );
      expect(
        page
          .getByRole('complementary', {name: 'Properties'})
          .getByRole('region')
          .elements()
          .map(r => r.getAttribute('aria-label')),
      ).toEqual([
        'Task',
        'Type',
        'Status',
        'Move to',
        'Requires',
        'Agents',
        'Work items',
        'Folder',
        'Context',
      ]);
    });

    it('shows the one being done and those after it of more than six, and the rest once asked', async () => {
      await openProperties(async (b, seeded) => {
        for (let n = 1; n <= 11; n += 1) {
          await addItem(b, seeded, `Step ${n}`, {
            status: n < 6 ? 'done' : n === 6 ? 'active' : 'todo',
          });
        }
      });

      expect(lines().map(([, text]) => text)).toEqual(
        [6, 7, 8, 9, 10, 11].map(n => `W${n}Step ${n}`),
      );
      await property('Work items')
        .getByRole('button', {name: '5 more'})
        .click();

      await expect.poll(() => lines().length).toBe(11);
      await expect
        .element(property('Work items').getByRole('button'))
        .not.toBeInTheDocument();
    });
  });

  it('moves nothing while the task is cancelled', async () => {
    await openProperties((b, {taskId}) => b.api.tasks.cancelTask({id: taskId}));

    expect(says('Status')()).toBe('To do· Cancelled');
    expect(says('Move to')()).toBe('Nothing moves while the task is cancelled');
    expect(ways()).toEqual([]);
    expect(says('Folder')()).toBe('W:\\worktrees\\TUK\\TUK-1');
  });

  it('moves nothing once the task is archived, and says its folder is gone', async () => {
    await openProperties((b, {taskId, column}) => {
      b.changeTask(taskId, {columnId: column.done});
      b.archive(taskId);
    });

    expect(says('Status')()).toBe('Done· Archived');
    expect(says('Move to')()).toBe('Nothing moves once the task is archived');
    expect(ways()).toEqual([]);
    expect(says('Folder')()).toBe('Gone: the task is archived');
  });
});
