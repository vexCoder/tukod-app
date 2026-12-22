import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {MoveOutcome} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {
  addItem,
  callsTo,
  type GivenTask,
  type Seeded,
  seedTask,
  WithTask,
} from '../testing/seed';
import {useApproval} from './use-approval';

type OnRefused = (taskId: string, outcome: MoveOutcome) => void;

/** What a card does with the hook: its column, a way to ask, and the dialog. */
function Approve({
  given: {task, board, card},
  onRefused,
}: {
  given: GivenTask;
  onRefused?: OnRefused | undefined;
}) {
  const approval = useApproval(task.projectId, onRefused);
  const done = board.columns.find(c => c.category === 'done')!;
  return (
    <>
      <p>{`In ${board.columns.find(c => c.id === card.columnId)?.name}`}</p>
      <button type="button" onClick={() => approval.ask(task, done)}>
        Drop on Done
      </button>
      {approval.dialog}
    </>
  );
}

/** TUK-1 in Review with its one work item done, and what asks to approve it. */
async function open(
  onRefused?: OnRefused,
  seed?: (b: FakeBackend, seeded: Seeded) => unknown,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google client', {status: 'done'});
    b.changeTask(seeded.taskId, {columnId: seeded.column.review});
    await seed?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {given => <Approve given={given} onRefused={onRefused} />}
      </WithTask>
    );
  });
  await expect.element(page.getByText('In Review')).toBeVisible();
  return {...mounted, ...seeded};
}

const ask = () => page.getByRole('button', {name: 'Drop on Done'}).click();
const dialog = () => page.getByRole('alertdialog', {name: 'Approve TUK-1?'});
const answer = (name: string) => dialog().getByRole('button', {name}).click();

describe('useApproval', () => {
  it('asks before the task moves, saying what goes and what stays', async () => {
    const {backend} = await open();

    await expect.element(dialog()).not.toBeInTheDocument();
    await ask();

    await expect
      .element(dialog())
      .toHaveTextContent(
        'Approve TUK-1?It moves to Done and its folder is deleted.Its branches stay. If its folder still holds something no branch has, tukod tells you before it goes.Not yetEscApproveEnter',
      );
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
    await expect.element(page.getByText('In Review')).toBeVisible();
  });

  it('leaves the task where it is when told not yet', async () => {
    const {backend} = await open();

    await ask();
    await answer('Not yet');

    await expect.element(dialog()).not.toBeInTheDocument();
    await expect.element(page.getByText('In Review')).toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([]);
  });

  it('moves the task to the done column once told to, and closes', async () => {
    const onRefused = vi.fn<OnRefused>();
    const {backend, taskId, column} = await open(onRefused);

    await ask();
    await answer('Approve');

    await expect.element(page.getByText('In Done')).toBeVisible();
    await expect.element(dialog()).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.done},
    ]);
    expect(onRefused).not.toHaveBeenCalled();
  });

  it('says why the workflow refused the move, tells who asked, and stays open', async () => {
    const onRefused = vi.fn<OnRefused>();
    const {taskId, column} = await open(onRefused, (b, seeded) =>
      b.refusals.set(seeded.column.done, 'Test cases must pass first'),
    );

    await ask();
    await answer('Approve');

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('Move to Done refused: Test cases must pass first');
    expect(onRefused.mock.calls).toEqual([
      [
        taskId,
        {
          moved: false,
          columnId: column.review,
          refusal: 'Test cases must pass first',
        },
      ],
    ]);
    await expect.element(page.getByText('In Review')).toBeVisible();
  });

  it('says why a move failed, and forgets it when asked again', async () => {
    const onRefused = vi.fn<OnRefused>();
    const {backend} = await open(onRefused);
    const {moveTask} = backend.api.tasks.board;
    backend.api.tasks.board.moveTask = async () => {
      throw new Error('The database is locked.');
    };

    await ask();
    await answer('Approve');
    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent('The database is locked.');
    await expect.element(page.getByText('In Review')).toBeVisible();
    expect(onRefused).not.toHaveBeenCalled();
    await answer('Not yet');
    await expect.element(dialog()).not.toBeInTheDocument();
    backend.api.tasks.board.moveTask = moveTask;
    await ask();

    await expect.element(dialog()).toBeVisible();
    await expect.element(dialog().getByRole('alert')).not.toBeInTheDocument();
    await answer('Approve');
    await expect.element(page.getByText('In Done')).toBeVisible();
  });
});
