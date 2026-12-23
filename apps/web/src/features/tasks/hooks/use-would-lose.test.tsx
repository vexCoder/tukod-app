import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardTask} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, type Seeded, seedTask, WithTask} from '../testing/seed';
import {useWouldLose} from './use-would-lose';

/** What a card does with the hook: what would be lost, its button and its dialog. */
function Held({task}: {task: BoardTask}) {
  const {loses, approve, error, dialog} = useWouldLose(task);
  return (
    <>
      {loses === null ? (
        <p>Nothing would be lost</p>
      ) : (
        <button type="button" onClick={approve}>
          Approve: {loses}
        </button>
      )}
      {error !== null && <p role="alert">{error}</p>}
      <p>{task.approvedAt === null ? 'Open' : 'Approved'}</p>
      {dialog}
    </>
  );
}

/** TUK-1 on its board, once `seed` has set it up. */
async function open(seed?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await seed?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({card}) => <Held task={card} />}
      </WithTask>
    );
  });
  await expect.element(page.getByText(/^(Open|Approved)$/)).toBeVisible();
  return {...mounted, ...seeded};
}

/** It is in Done, with something in its folder no branch has. */
function wouldLose(b: FakeBackend, {taskId, column}: Seeded) {
  b.changeTask(taskId, {columnId: column.done});
  b.taskSays(taskId, 'would_lose', {message: '2 commits are on no branch.'});
}

const nothing = () => page.getByText('Nothing would be lost');
const approve = () =>
  page.getByRole('button', {name: 'Approve: 2 commits are on no branch.'});
const dialog = () =>
  page.getByRole('alertdialog', {name: 'Approve TUK-1 anyway?'});

describe('useWouldLose', () => {
  it('has nothing for a task that isn’t done, or whose agent stopped', async () => {
    await open((b, {taskId}) =>
      b.stopLoop(taskId, b.nodes.find(n => n.type === 'send')!.id),
    );

    await expect.element(nothing()).toBeVisible();
  });

  it('asks before approving anyway, saying what is lost, and keeps it when told to', async () => {
    const {backend} = await open(wouldLose);

    await approve().click();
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

    await approve().click();
    await dialog().getByRole('button', {name: 'Approve anyway'}).click();

    await expect
      .element(page.getByText('Approved', {exact: true}))
      .toBeVisible();
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(nothing()).toBeVisible();
    expect(callsTo(backend, 'tasks.board.approveAnyway')).toEqual([{taskId}]);
  });

  it('says why it couldn’t be approved, with the dialog closed', async () => {
    const {backend} = await open(wouldLose);
    backend.api.tasks.board.approveAnyway = async () => {
      throw new Error('The database is locked.');
    };

    await approve().click();
    await dialog().getByRole('button', {name: 'Approve anyway'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The database is locked.');
    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(approve()).toBeVisible();
  });
});
