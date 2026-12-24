import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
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
import {useMoves} from './use-moves';

/** What the board does with the hook: where the task is, what it says, and a move to each column. */
function Mover({given: {task, board, card}}: {given: GivenTask}) {
  const moves = useMoves(task.projectId, board);
  return (
    <>
      <p>{`In ${board.columns.find(c => c.id === card.columnId)?.name}`}</p>
      <p data-testid="refused">{moves.refusedOf(card)?.text}</p>
      <p data-testid="error">{moves.errorOf(card)}</p>
      <p data-testid="toast">{moves.toast?.text}</p>
      {board.columns.map(column => (
        <button
          key={column.id}
          type="button"
          onClick={() => void moves.move(card, column.id)}
        >
          {`To ${column.name}`}
        </button>
      ))}
      <button type="button" onClick={moves.closeToast}>
        Close
      </button>
    </>
  );
}

async function open(seed?: (b: FakeBackend, seeded: Seeded) => unknown) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await seed?.(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {given => <Mover given={given} />}
      </WithTask>
    );
  });
  await expect.element(page.getByText('In To do')).toBeVisible();
  return {...mounted, ...seeded};
}

const press = (name: string) =>
  page.getByRole('button', {name, exact: true}).click();
const said = (which: string) => page.getByTestId(which);
const REFUSED = 'Finish first: its work items (it has none yet)';

describe('useMoves', () => {
  it('moves the task, and asks for nothing where it already is', async () => {
    const {backend, taskId, column} = await open();

    await press('To To do');
    await press('To In progress');

    await expect.element(page.getByText('In In progress')).toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.doing},
    ]);
  });

  it('says what it still needs when it starts anyway', async () => {
    await open(async (b, {projectId, taskId}) => {
      const {id} = await b.api.tasks.createTask({
        projectId,
        title: 'Find accounts',
        type: 'feat',
      });
      b.needs.set(taskId, [id]);
    });

    await press('To In progress');

    await expect.element(page.getByText('In In progress')).toBeVisible();
    await expect
      .element(said('toast'))
      .toHaveTextContent('TUK-1 needs TUK-2 done first, and it isn’t yet.');
    await expect.element(said('refused')).toBeEmptyDOMElement();
  });

  it('moves it to a done column like any other, asking nothing', async () => {
    const {backend, taskId, column} = await open((b, seeded) =>
      addItem(b, seeded, 'Users table', {status: 'done'}),
    );

    await press('To Done');

    await expect.element(page.getByText('In Done')).toBeVisible();
    expect(callsTo(backend, 'tasks.board.moveTask')).toEqual([
      {taskId, to: column.done},
    ]);
    expect(page.getByRole('alertdialog').elements()).toEqual([]);
  });

  it('says why the workflow refused it, until it moves on', async () => {
    await open();

    await press('To Review');

    await expect
      .element(said('refused'))
      .toHaveTextContent(`Move to Review refused: ${REFUSED}`);
    await expect
      .element(said('toast'))
      .toHaveTextContent(`TUK-1 can’t move to Review: ${REFUSED}.`);
    await press('Close');
    await expect.element(said('toast')).toHaveTextContent('');
    await expect
      .element(said('refused'))
      .toHaveTextContent(`Move to Review refused: ${REFUSED}`);
    await press('To In progress');
    await expect.element(said('refused')).toHaveTextContent('');
  });

  it('says why a move failed, until the next one', async () => {
    const {backend, column} = await open();
    const [doing] = backend.columns.splice(
      backend.columns.findIndex(c => c.id === column.doing),
      1,
    );

    await press('To In progress');

    await expect.poll(() => said('error').element().textContent).not.toBe('');
    backend.columns.push(doing!);
    await press('To In progress');
    await expect.element(said('error')).toHaveTextContent('');
  });
});
