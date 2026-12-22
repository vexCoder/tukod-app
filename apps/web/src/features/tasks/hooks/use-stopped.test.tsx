import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardTask} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {
  addItem,
  callsTo,
  type Seeded,
  seedTask,
  WithTask,
} from '../testing/seed';
import {useStoppedTask} from './use-stopped';

/** What a card does with the hook: what stopped, its buttons and its dialog. */
function Stopped({task}: {task: BoardTask}) {
  const {stopped, error, dialog} = useStoppedTask(task);
  return (
    <>
      {stopped === null ? (
        <p>Nothing stopped</p>
      ) : (
        <section aria-label={stopped.title}>
          <p>{stopped.message}</p>
          <button type="button" onClick={stopped.go}>
            {stopped.goLabel}
          </button>
          {stopped.stop && (
            <button type="button" onClick={stopped.stop}>
              Stop here
            </button>
          )}
        </section>
      )}
      {error !== null && <p role="alert">{error}</p>}
      <p>{task.approvedAt === null ? 'Open' : 'Approved'}</p>
      {dialog}
    </>
  );
}

/** TUK-1 in In progress with one work item, once `seed` has set it up. */
async function open(seed?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google client');
    b.changeTask(seeded.taskId, {columnId: seeded.column.doing});
    await seed?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({card}) => <Stopped task={card} />}
      </WithTask>
    );
  });
  await expect.element(page.getByText(/^(Open|Approved)$/)).toBeVisible();
  return {...mounted, ...seeded};
}

/** The workflow went round to a Send of it to Build five times. */
function loops(b: FakeBackend, {taskId}: Seeded) {
  b.stopLoop(taskId, b.nodes.find(n => n.type === 'send')!.id);
}

/** What Build was told is kept, to tell it again. */
function holds(b: FakeBackend, {taskId, buildId}: Seeded) {
  b.changeTask(taskId, {
    heldSend: {
      nodeId: b.nodes.find(n => n.type === 'send')!.id,
      agentId: buildId,
      text: 'Do the work items of TUK-1.',
      event: 'task_moved',
      at: new Date().toISOString(),
    },
  });
}

/** Its agent was stopped part-way through its work items. */
function stops(b: FakeBackend, seeded: Seeded) {
  const {taskId} = seeded;
  holds(b, seeded);
  b.taskSays(taskId, 'work_stopped', {
    agent: 'Build',
    message: 'Build was stopped.',
  });
}

/** It is in Done, with something in its folder no branch has. */
function wouldLose(b: FakeBackend, {taskId, column}: Seeded) {
  b.changeTask(taskId, {columnId: column.done});
  b.taskSays(taskId, 'would_lose', {
    message: '2 commits are on no branch.',
  });
}

const box = (title: string) => page.getByRole('region', {name: title});
const nothing = () => page.getByText('Nothing stopped');
const button = (name: string) => page.getByRole('button', {name, exact: true});
const buttons = (title: string) =>
  box(title)
    .getByRole('button')
    .elements()
    .map(b => b.textContent);
const dialog = () =>
  page.getByRole('alertdialog', {name: 'Approve TUK-1 anyway?'});

describe('useStoppedTask', () => {
  it('has nothing for a task that goes on', async () => {
    await open();

    await expect.element(nothing()).toBeVisible();
  });

  it('has nothing for a task only refused a move', async () => {
    await open((b, {taskId}) =>
      b.taskSays(taskId, 'move_refused', {
        to: 'Review',
        message: '3 at a time.',
      }),
    );

    await expect.element(nothing()).toBeVisible();
  });

  it('says what stopped, with a way to go on and one to leave it', async () => {
    await open(stops);

    await expect
      .element(box('It stopped').getByRole('paragraph'))
      .toHaveTextContent('Build was stopped.');
    expect(buttons('It stopped')).toEqual(['Keep going', 'Stop here']);
  });

  it('says its work stopped part-way when the story has no words for it', async () => {
    await open(holds);

    await expect
      .element(box('It stopped').getByRole('paragraph'))
      .toHaveTextContent('Its work stopped part-way.');
  });

  it('has nothing while something else waits on you first', async () => {
    const {backend, taskId} = await open(stops);
    await expect.element(box('It stopped')).toBeVisible();

    await backend.api.tasks.questions.askQuestion({
      taskId,
      text: 'Which scopes?',
      options: [],
      multiple: false,
    });
    backend.changeTask(taskId, {});

    await expect.element(nothing()).toBeVisible();
  });

  it('goes on with what it held back when told to keep going', async () => {
    const {backend, taskId} = await open(loops);
    await expect
      .element(box('It stopped').getByRole('paragraph'))
      .toHaveTextContent(
        'The workflow went to Build 5 times on its own. Keep going?',
      );

    await button('Keep going').click();

    await expect.element(nothing()).toBeVisible();
    expect(callsTo(backend, 'tasks.board.keepGoing')).toEqual([{taskId}]);
    expect(callsTo(backend, 'tasks.board.stopHere')).toEqual([]);
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it('lets it be when told to stop here', async () => {
    const {backend, taskId} = await open(loops);

    await button('Stop here').click();

    await expect.element(nothing()).toBeVisible();
    expect(callsTo(backend, 'tasks.board.stopHere')).toEqual([{taskId}]);
    expect(callsTo(backend, 'tasks.board.keepGoing')).toEqual([]);
  });

  it('says why it can’t go on, and forgets it on the next try', async () => {
    const {backend, buildId} = await open(loops);
    const [build] = backend.agents.splice(
      backend.agents.findIndex(a => a.id === buildId),
      1,
    );

    await button('Keep going').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'The workflow no longer has the agent it was for. Move the task instead.',
      );
    await expect.element(box('It stopped')).toBeVisible();
    backend.agents.push(build!);
    await button('Keep going').click();

    await expect.element(nothing()).toBeVisible();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it('says why a call failed', async () => {
    const {backend} = await open(loops);
    backend.api.tasks.board.stopHere = async () => {
      throw new Error('The database is locked.');
    };

    await button('Stop here').click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The database is locked.');
    await expect.element(box('It stopped')).toBeVisible();
  });

  it('says a task isn’t approved yet when its folder holds what would be lost, with nothing to stop', async () => {
    await open(wouldLose);

    await expect
      .element(box('Not approved yet').getByRole('paragraph'))
      .toHaveTextContent('2 commits are on no branch.');
    expect(buttons('Not approved yet')).toEqual(['Approve anyway']);
  });

  it('asks before approving anyway, saying what is lost, and keeps it when told to', async () => {
    const {backend} = await open(wouldLose);

    await button('Approve anyway').click();
    await expect
      .element(dialog())
      .toHaveTextContent(
        'Approve TUK-1 anyway?2 commits are on no branch.Its branches stay.It can’t be undone.Keep itEscApprove anywayEnter',
      );
    await dialog().getByRole('button', {name: 'Keep it'}).click();

    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(page.getByText('Open', {exact: true})).toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([]);
  });

  it('approves it anyway once told to', async () => {
    const {backend, taskId} = await open(wouldLose);

    await button('Approve anyway').click();
    await dialog().getByRole('button', {name: 'Approve anyway'}).click();

    await expect
      .element(page.getByText('Approved', {exact: true}))
      .toBeVisible();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(nothing()).toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([{taskId}]);
  });
});
