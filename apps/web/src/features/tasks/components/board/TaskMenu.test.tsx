import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useTaskEditor} from '@/stores/task-editor';
import {type Seeded, seedTask, WithTask} from '../../testing/seed';
import {TaskMenu} from './TaskMenu';

/** TUK-1's menu, open, once `more` has set the task up. */
async function openMenu(
  more: (b: FakeBackend, seeded: Seeded) => Promise<unknown> | void = () => {},
) {
  const onMove = vi.fn<(to: string) => void>();
  const onPress = vi.fn<(agent: {id: string; running: boolean}) => void>();
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more(b, seeded);
    return (
      <WithTask taskId={seeded.taskId}>
        {({card, board}) => (
          <TaskMenu
            task={card}
            board={board}
            onMove={onMove}
            onPress={({id, running}) => onPress({id, running})}
          >
            <p>TUK-1 Google auth</p>
          </TaskMenu>
        )}
      </WithTask>
    );
  });
  await page.getByText('TUK-1 Google auth').click({button: 'right'});
  await expect.element(page.getByRole('menu')).toBeVisible();
  return {...mounted, ...seeded, onMove, onPress};
}

const items = () =>
  page
    .getByRole('menuitem')
    .elements()
    .map(item => item.textContent);
const item = (name: string | RegExp) => page.getByRole('menuitem', {name});
const agents = () => page.getByRole('group', {name: 'Agents'});

/** Build works on the task. */
const working = (b: FakeBackend, {taskId}: Seeded) => {
  b.setStatus(b.addAgentSession(taskId).id, 'working');
};
/** Build was stopped by the person before it was done. */
const stopped = async (b: FakeBackend, seeded: Seeded) => {
  working(b, seeded);
  await b.api.tasks.board.stopAgent({
    taskId: seeded.taskId,
    agentId: seeded.buildId,
  });
};

describe('TaskMenu', () => {
  it('has an open task move, be edited, cancelled, archived and deleted, and no agent before one worked', async () => {
    await openMenu();

    expect(items()).toEqual([
      'Move to',
      'Edit task',
      'Cancel task…',
      'Archive…',
      'Delete task…',
    ]);
    await expect.element(agents()).not.toBeInTheDocument();
  });

  it('stops an agent that runs from its row', async () => {
    const {onPress, buildId} = await openMenu(working);
    const build = agents().getByRole('menuitem', {name: /^Build running/});

    await expect.element(build).toHaveAttribute('title', 'Stop Build');
    await build.click();

    expect(onPress.mock.calls).toEqual([[{id: buildId, running: true}]]);
  });

  it('continues an agent that was stopped from its row', async () => {
    const {onPress, buildId} = await openMenu(stopped);
    const build = agents().getByRole('menuitem', {
      name: 'Build stopped by you',
    });

    await expect.element(build).toHaveAttribute('title', 'Continue Build');
    await build.click();

    expect(onPress.mock.calls).toEqual([[{id: buildId, running: false}]]);
  });

  it('has nothing to do for an agent that finished', async () => {
    const {onPress} = await openMenu((b, {taskId}) => {
      b.addAgentSession(taskId);
    });
    const build = agents().getByRole('menuitem', {name: /^Build stopped/});

    await expect.element(build).toHaveAttribute('aria-disabled', 'true');
    expect(build.element().querySelector('svg.fill-current')).toBeNull();
    await build.click({force: true});

    expect(onPress).not.toHaveBeenCalled();
  });

  it('moves it to one of the other columns', async () => {
    const {onMove, column} = await openMenu();

    await item('Move to').hover();
    await expect.element(item('Review')).toBeVisible();
    expect(items()).toEqual([
      'Move to',
      'In progress',
      'Review',
      'Done',
      'Edit task',
      'Cancel task…',
      'Archive…',
      'Delete task…',
    ]);
    await item('Review').click();

    expect(onMove.mock.calls).toEqual([[column.review]]);
  });

  it('opens the task’s page to edit it', async () => {
    const {history, projectId, taskId} = await openMenu();

    await item('Edit task').click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
    expect(useTaskEditor.getState().taskId).toBe(taskId);
  });

  it('asks before it cancels', async () => {
    await openMenu();

    await item('Cancel task…').click();

    await expect
      .element(page.getByRole('alertdialog', {name: 'Cancel TUK-1?'}))
      .toBeVisible();
  });

  it('only brings back, archives or deletes a cancelled one', async () => {
    await openMenu(async (b, seeded) => {
      await stopped(b, seeded);
      await b.api.tasks.cancelTask({id: seeded.taskId});
    });

    expect(items()).toEqual(['Restore task', 'Archive…', 'Delete task…']);
  });

  it('only deletes an archived one', async () => {
    await openMenu((b, {taskId}) => b.archive(taskId));

    expect(items()).toEqual(['Delete task…']);
  });
});
