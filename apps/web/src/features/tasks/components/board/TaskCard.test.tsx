import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithTask,
} from '../../testing/seed';
import {TaskCard, type TaskCardProps} from './TaskCard';

const card = () => page.getByRole('article', {name: 'TUK-1 Google auth'});

/** TUK-1, Google auth, on its card as the board has it, once `more` has set it up. */
async function mountCard(
  more: (b: FakeBackend, seeded: Seeded) => Promise<unknown> | void = () => {},
  props: Partial<TaskCardProps> = {},
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({card: task, board}) => (
          <TaskCard task={task} board={board} onMove={() => {}} {...props} />
        )}
      </WithTask>
    );
  });
  await expect.element(card()).toBeVisible();
  return {...mounted, ...seeded};
}

/** Its one line: how it is toned, and what it says. */
const line = () => {
  const shown = card().element().querySelector('[data-tone]');
  return shown && [shown.getAttribute('data-tone'), shown.textContent];
};
const button = (name: string) => card().getByRole('button', {name});
const nodeOf = (b: FakeBackend, type: string) =>
  b.nodes.find(n => n.type === type)!.id;

/** Build's work on W1 failed: what it was told is kept, to tell it again. */
const stuck = async (b: FakeBackend, seeded: Seeded) => {
  await addItem(b, seeded, 'Google OAuth client');
  b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
  b.addAgentSession(seeded.taskId);
  b.holdBack(seeded.taskId, {
    nodeId: nodeOf(b, 'send'),
    agentId: seeded.buildId,
    text: 'Do the work items of TUK-1.',
    event: 'task_moved',
    why: 'failed',
    message: 'it hit its limit',
  });
};
/** A loop to Build, held back after 5 rounds. */
const looped = (b: FakeBackend, {taskId}: Seeded) =>
  b.stopLoop(taskId, nodeOf(b, 'send'));
/** Moved to Done, but its folder holds a commit no branch has. */
const wouldLose = (b: FakeBackend, {taskId, column}: Seeded) => {
  b.changeTask(taskId, {columnId: column.done});
  b.taskSays(taskId, 'would_lose', {message: '1 commit is on no branch.'});
};

describe('TaskCard', () => {
  it('opens the task’s page from its title, with its type and its goal’s first line', async () => {
    const {projectId, taskId} = await mountCard((b, seeded) =>
      b.changeTask(seeded.taskId, {
        goal: 'People sign in with Google\nand stay signed in',
      }),
    );

    await expect
      .element(card().getByRole('link', {name: 'Google auth'}))
      .toHaveAttribute('href', `/projects/${projectId}/tasks/${taskId}`);
    await expect
      .element(card().getByText('People sign in with Google'))
      .toBeVisible();
    await expect.element(card().getByText('feat')).toBeVisible();
  });

  it('counts how many of its work items are done', async () => {
    await mountCard(async (b, seeded) => {
      await addItem(b, seeded, 'One', {status: 'done'});
      await addItem(b, seeded, 'Two', {status: 'active'});
      await addItem(b, seeded, 'Three');
    });

    await expect
      .element(card().getByLabelText('1 of 3 work items done'))
      .toBeVisible();
  });

  it('counts its work items’ test cases passed', async () => {
    await mountCard(async (b, seeded) => {
      const {taskId} = seeded;
      for (const number of [1, 2]) {
        await addItem(b, seeded, `Item ${number}`);
        await b.api.tasks.testCases.addTestCase({
          taskId,
          number,
          text: 'Works',
        });
      }
      b.testCases[1]!.status = 'passed';
      b.changeTask(taskId, {});
    });

    await expect
      .element(card().getByLabelText('1 of 2 tests passed'))
      .toBeVisible();
  });

  it('counts nothing and says nothing while it has no work items and no one works', async () => {
    await mountCard();

    expect(card().element().textContent).toBe('Google authTUK-1feat');
    expect(card().element().querySelector('[aria-label*=" of "]')).toBeNull();
    await expect.element(card()).toHaveAttribute('data-state', 'idle');
  });

  it('names the work item being done, and glows, while its agent works', async () => {
    const {backend, taskId} = await mountCard(async (b, seeded) => {
      await addItem(b, seeded, 'Google OAuth client');
      await addItem(b, seeded, 'Callback route');
      b.setStatus(b.startItem(seeded.taskId, 1).id, 'working');
    });

    expect(line()).toEqual(['working', 'W1Google OAuth client']);
    await expect.element(card()).toHaveAttribute('data-state', 'working');

    // Once W1 is done, the next is named in its place.
    backend.finishItem(taskId, 1);
    backend.startItem(taskId, 2);
    await expect.element(card().getByText('Callback route')).toBeVisible();
    await expect
      .element(card().getByText('Google OAuth client'))
      .not.toBeInTheDocument();
  });

  it('names the agent that works while no work item is being done, as on a comment', async () => {
    await mountCard((b, seeded) => {
      b.setStatus(b.addAgentSession(seeded.taskId).id, 'working');
    });

    expect(line()).toEqual(['working', 'Build is working']);
  });

  it('needs you while an agent waits for permission', async () => {
    await mountCard(async (b, seeded) => {
      await addItem(b, seeded, 'Google OAuth client');
      b.setStatus(b.startItem(seeded.taskId, 1).id, 'waiting');
    });

    expect(line()).toEqual([
      'needs-you',
      'Needs you: An agent asks for permission.',
    ]);
    await expect.element(card()).toHaveAttribute('data-state', 'idle');
  });

  it('needs you while a question waits, though its agent works', async () => {
    await mountCard(async (b, {taskId}) => {
      b.setStatus(b.addAgentSession(taskId).id, 'working');
      await b.api.tasks.questions.askQuestion({taskId, text: 'Which scopes?'});
    });

    expect(line()).toEqual(['needs-you', 'Needs you: Which scopes?']);
  });

  it('says why a move of it was refused before, in red', async () => {
    await mountCard((b, {taskId}) =>
      b.taskSays(taskId, 'move_refused', {
        from: 'To do',
        to: 'In progress',
        by: 'agent',
        message: '3 at a time.',
      }),
    );

    expect(line()).toEqual([
      'failed',
      'Not moved to In progress. 3 at a time.',
    ]);
    expect(card().getByRole('button').elements()).toEqual([]);
  });

  it('leads with a move just refused, on a red edge', async () => {
    await mountCard(
      async (b, {taskId}) => {
        await b.api.tasks.questions.askQuestion({
          taskId,
          text: 'Which scopes?',
        });
      },
      {refused: {text: 'Move to In progress refused: 3 at a time', id: 'r1'}},
    );

    expect(line()).toEqual([
      'failed',
      'Move to In progress refused: 3 at a time',
    ]);
    await expect.element(card()).toHaveAttribute('data-refused', '');
  });

  it('says what couldn’t be done with it', async () => {
    await mountCard(undefined, {error: 'The board is busy.'});

    await expect
      .element(card().getByRole('alert'))
      .toHaveTextContent('The board is busy.');
  });

  it('stops its agent from the end of its line, which then says so and continues it', async () => {
    const {backend, taskId, buildId} = await mountCard(async (b, seeded) => {
      b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
      b.workflowSent(seeded.taskId, nodeOf(b, 'send'), 'Do the work items.');
      b.setStatus(b.sessions.at(-1)!.id, 'working');
    });
    expect(line()).toEqual(['working', 'Build is working']);

    await button('Stop Build').click();

    await expect.poll(line).toEqual(['quiet', 'Build stopped by you']);
    expect(callsTo(backend, 'tasks.board.stopAgent')).toEqual([
      {taskId, agentId: buildId},
    ]);
    await expect.element(card()).toHaveAttribute('data-state', 'idle');
    expect(button('Stop Build').elements()).toEqual([]);
    await button('Continue Build').click();

    await expect.element(button('Continue Build')).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.continueAgent')).toEqual([
      {taskId, agentId: buildId},
    ]);
  });

  it('says in red that its agent failed, and tells it again on Continue', async () => {
    const {backend, taskId, buildId} = await mountCard(stuck);
    expect(line()).toEqual(['failed', 'Build failed: it hit its limit']);

    await button('Continue Build').click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.continueAgent'))
      .toEqual([{taskId, agentId: buildId}]);
    await expect.element(button('Continue Build')).not.toBeInTheDocument();
    expect(
      backend.events
        .filter(e => e.type === 'prompt')
        .map(e => (e.data as {text: string}).text),
    ).toEqual(['Do the work items of TUK-1.']);
  });

  it('continues a loop that was stopped', async () => {
    await mountCard(looped);
    expect(line()).toEqual([
      'quiet',
      'Build stopped: it went round 5 times on its own',
    ]);

    await button('Continue Build').click();

    await expect.element(button('Continue Build')).not.toBeInTheDocument();
    expect(line()).toBeNull();
  });

  it('says why it can’t go on', async () => {
    const {backend} = await mountCard(looped);
    // The workflow lost the agent meanwhile, before this card hears.
    backend.agents.splice(0);

    await button('Continue Build').click();

    await expect
      .element(card().getByRole('alert'))
      .toHaveTextContent(
        'The workflow no longer has the agent it was for. Move the task instead.',
      );
    // There is no such agent to continue any more.
    await expect.element(button('Continue Build')).not.toBeInTheDocument();
  });

  it('asks before approving it when its folder still holds something, saying what', async () => {
    const {backend, taskId} = await mountCard(wouldLose);
    const dialog = page.getByRole('alertdialog', {
      name: 'Approve TUK-1 anyway?',
    });
    expect(line()).toEqual([
      'needs-you',
      'Needs you: 1 commit is on no branch.',
    ]);

    await button('Approve anyway').click();
    await expect
      .element(dialog.getByText('1 commit is on no branch.'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([]);
    await dialog.getByRole('button', {name: 'Approve anyway'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([{taskId}]);
    await expect.element(button('Approve anyway')).not.toBeInTheDocument();
    expect(backend.tasks[0]!.approvedAt).toBeInstanceOf(Date);
  });

  it.each([
    [
      'cancelled',
      (b: FakeBackend, taskId: string) => b.api.tasks.cancelTask({id: taskId}),
    ],
    ['approved', async (b: FakeBackend, taskId: string) => b.approve(taskId)],
  ])('is faint once %s, with nothing waiting or to do', async (_, close) => {
    await mountCard(async (b, seeded) => {
      await stuck(b, seeded);
      await close(b, seeded.taskId);
    });
    const plain = document.createElement('span');
    plain.className = 'text-muted';
    document.body.append(plain);
    const muted = getComputedStyle(plain).color;
    plain.remove();

    expect(getComputedStyle(card().getByRole('link').element()).color).toBe(
      muted,
    );
    expect(line()).toBeNull();
    expect(card().getByRole('button').elements()).toEqual([]);
  });
});
