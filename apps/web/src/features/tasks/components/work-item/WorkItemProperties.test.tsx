import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithItem,
} from '../../testing/seed';
import type {OneLine} from '../../utils/board/one-line';
import {WorkItemProperties} from './WorkItemProperties';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

/**
 * W1's properties, once `more` has set it up, with its one line `line`, on
 * a task locked as `locked` says.
 */
async function openProperties(
  more?: (b: FakeBackend, seeded: Seeded) => Promise<unknown>,
  line: OneLine | null = null,
  locked: LockedBy = null,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await (more ?? (() => addItem(b, seeded, 'Google OAuth client')))(
      b,
      seeded,
    );
    return (
      <ReadOnly value={locked}>
        <WithItem taskId={seeded.taskId} number={1}>
          {({task, board, item}) => (
            <WorkItemProperties
              task={task}
              item={item}
              board={board}
              line={line}
            />
          )}
        </WithItem>
      </ReadOnly>
    );
  });
  await expect.element(properties()).toBeVisible();
  return {...mounted, ...seeded};
}

/** A time as the page shows it: `14:09`. */
const hhmm = (at: Date) =>
  `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;

const properties = () => page.getByRole('complementary', {name: 'Properties'});
const property = (name: string) => properties().getByRole('region', {name});
const inColumn =
  (column: keyof Seeded['column']) => (b: FakeBackend, seeded: Seeded) =>
    addItem(b, seeded, 'Google OAuth client', {column});

describe('WorkItemProperties', () => {
  it('says where it is, and that it waits for you where the workflow sends it to no agent', async () => {
    await openProperties(inColumn('todo'));

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Waits for you');
  });

  it('says which named agent its column sends it to, and that it is idle', async () => {
    await openProperties(inColumn('doing'));

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Build is idleIn progress sends it to Build',
      );
  });

  it('names the agent working on it now', async () => {
    await openProperties(
      async (b, seeded) => {
        await inColumn('doing')(b, seeded);
        b.setStatus(b.addWorkItemSession(seeded.taskId, 1).id, 'working');
      },
      {tone: 'working', about: 'tool', text: 'Ran', id: 'e1'},
    );

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Build is workingIn progress sends it to Build',
      );
  });

  it('says what its one line says when something failed', async () => {
    await openProperties(inColumn('todo'), {
      tone: 'failed',
      about: 'refused',
      text: 'Move to In progress refused: 3 at a time',
      id: 'e1',
    });

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusTo do· Move to In progress refused: 3 at a time',
      );
  });

  it('says so when it is in no column', async () => {
    await openProperties(async (b, seeded) => {
      const item = await addItem(b, seeded, 'Google OAuth client');
      b.changeWorkItem(seeded.taskId, item.number, {columnId: null});
    });

    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusIn no column· Waits for you');
  });

  it('has no Agents while no named agent has talked about it', async () => {
    await openProperties(inColumn('doing'));

    await expect.element(property('Folder')).toBeVisible();
    await expect.element(property('Agents')).not.toBeInTheDocument();
  });

  it('lists its named agents after Status, each with its conversation, and since when', async () => {
    const {backend} = await openProperties(async (b, seeded) => {
      await inColumn('doing')(b, seeded);
      b.setStatus(b.addWorkItemSession(seeded.taskId, 1).id, 'working');
    });
    const started = backend.sessions.find(s => s.agentId !== null)!.createdAt;

    await expect
      .element(property('Agents').getByRole('listitem', {name: 'Build'}))
      .toHaveTextContent(
        `Buildworking · its conversation since ${hhmm(started)}`,
      );
    const names = [...properties().element().querySelectorAll('section')].map(
      section => section.getAttribute('aria-label'),
    );
    expect(names.slice(0, 2)).toEqual(['Status', 'Agents']);
  });

  it('never shows a cleared conversation as current: it says when it was cleared, then the new one', async () => {
    const {backend, taskId} = await openProperties(async (b, seeded) => {
      await inColumn('doing')(b, seeded);
      b.workflowSent(seeded.taskId, 1, 'n1', 'Do W1.');
      b.clearSession(seeded.taskId, 1, 'Build');
    });
    const build = () =>
      property('Agents').getByRole('listitem', {name: 'Build'});
    const clearedAt = backend.events.find(
      e => e.type === 'session_cleared',
    )!.createdAt;

    await expect
      .element(build())
      .toHaveTextContent(
        `Buildno conversation · cleared at ${hhmm(clearedAt)}`,
      );
    const fresh = backend.workflowSent(taskId, 1, 'n1', 'Do W1 again.');

    await expect
      .element(build())
      .toHaveTextContent(
        `Buildidle · a new conversation since ${hhmm(fresh.createdAt)}`,
      );
  });

  it('shows its own folder, where its agents change code', async () => {
    await openProperties(async (b, seeded) => {
      const item = await addItem(b, seeded, 'Google OAuth client');
      b.changeWorkItem(seeded.taskId, item.number, {
        worktreePath: 'W:\\worktrees\\TUK\\TUK-1\\W1',
      });
    });

    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderW:\\worktrees\\TUK\\TUK-1\\W1');
  });

  it('says its folder is gone once the task is approved', async () => {
    await openProperties(undefined, null, 'approved');

    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderGone: the task was approved');
  });

  it('says a folder not made yet as such', async () => {
    await openProperties();

    await expect
      .element(property('Folder'))
      .toHaveTextContent('FolderNot made yet');
  });

  it('offers every other column to move it to, in the board’s order', async () => {
    await openProperties(inColumn('doing'));

    expect(
      property('Move to')
        .getByRole('button')
        .elements()
        .map(button => button.textContent),
    ).toEqual(['To do', 'Done']);
  });

  it('moves it to the column picked', async () => {
    const {backend, taskId, column} = await openProperties(inColumn('todo'));

    await property('Move to')
      .getByRole('button', {name: 'In progress'})
      .click();

    await expect
      .element(property('Status'))
      .toHaveTextContent(
        'StatusIn progress· Build is idleIn progress sends it to Build',
      );
    expect(callsTo(backend, 'tasks.board.moveWorkItem')).toEqual([
      {taskId, number: 1, to: column.doing},
    ]);
  });

  it('says why the workflow refused the move, and leaves it where it was', async () => {
    const {backend, column} = await openProperties(inColumn('todo'));
    backend.refusals.set(column.done, '3 at a time');

    await property('Move to').getByRole('button', {name: 'Done'}).click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent('Move to Done refused: 3 at a time');
    await expect
      .element(property('Status'))
      .toHaveTextContent('StatusTo do· Waits for you');
  });

  it('says why a move was refused outright', async () => {
    const {backend} = await openProperties(inColumn('todo'));
    backend.workItems.splice(0, 1);

    await property('Move to')
      .getByRole('button', {name: 'In progress'})
      .click();

    await expect
      .element(property('Move to').getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
  });

  it('moves nothing on a cancelled or approved task, saying so', async () => {
    await openProperties(inColumn('todo'), null, 'cancelled');
    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves while the task is cancelled');
    expect(property('Move to').getByRole('button').elements()).toEqual([]);
  });

  it('moves nothing once the task is approved', async () => {
    await openProperties(inColumn('todo'), null, 'approved');

    await expect
      .element(property('Move to'))
      .toHaveTextContent('Move toNothing moves once the task is approved');
  });

  it('has no approval of its own: only the task is approved', async () => {
    await openProperties();

    await expect.element(property('Approval')).not.toBeInTheDocument();
  });

  it('says when it is in no milestone and serves no goal', async () => {
    await openProperties();

    await expect
      .element(property('Milestone'))
      .toHaveTextContent('MilestoneIn no milestone');
    await expect
      .element(property('Goals'))
      .toHaveTextContent('GoalsIt serves no goal yet');
  });

  it('shows its milestone, and only the goals it serves', async () => {
    await openProperties(async (b, seeded) => {
      const {taskId} = seeded;
      await b.api.tasks.milestones.addMilestone({
        taskId,
        title: 'Sign-in works',
        description: 'The OAuth client and its callback',
      });
      await b.api.tasks.goals.addGoal({
        taskId,
        text: 'People sign in with Google',
        description: '',
      });
      await b.api.tasks.goals.addGoal({
        taskId,
        text: 'Sessions survive a restart',
        description: 'Tokens live in the OS keychain',
      });
      await addItem(b, seeded, 'Google OAuth client', {
        milestone: 1,
        goals: [2],
      });
    });

    await expect
      .element(property('Milestone'))
      .toHaveTextContent(
        'MilestoneM1Sign-in worksThe OAuth client and its callback',
      );
    await expect
      .element(property('Goals'))
      .toHaveTextContent(
        'GoalsG2Sessions survive a restartTokens live in the OS keychain',
      );
  });

  it('adds a tag to it from the project’s tags', async () => {
    let db = '';
    const {backend, taskId} = await openProperties(async (b, seeded) => {
      const {projectId} = seeded;
      await b.api.projects.tags.addTag({projectId, name: 'api'});
      db = (await b.api.projects.tags.addTag({projectId, name: 'db'})).id;
      await addItem(b, seeded, 'Google OAuth client');
    });

    await property('Tags').getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();

    await expect
      .poll(() => callsTo(backend, 'tasks.workItems.updateWorkItem'))
      .toEqual([{taskId, number: 1, tagIds: [db]}]);
    await expect
      .element(property('Tags').getByRole('button', {name: 'Remove db'}))
      .toBeVisible();
  });

  it('shows a tag picked at once, and takes it off again with why once refused', async () => {
    const {backend} = await openProperties(async (b, seeded) => {
      await b.api.projects.tags.addTag({
        projectId: seeded.projectId,
        name: 'db',
      });
      await addItem(b, seeded, 'Google OAuth client');
    });
    let refuse!: () => void;
    backend.api.tasks.workItems.updateWorkItem = () =>
      new Promise((_, reject) => {
        refuse = () => reject(new Error('The task has no work item W1.'));
      });
    const chip = () =>
      property('Tags').getByRole('button', {name: 'Remove db'});

    await property('Tags').getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'db'}).click();
    await expect.element(chip()).toBeVisible();
    await expect.poll(() => refuse).toBeTypeOf('function');
    refuse();

    await expect
      .element(properties().getByRole('alert'))
      .toHaveTextContent('The task has no work item W1.');
    await expect.element(chip()).not.toBeInTheDocument();
  });
});
