import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {BoardTask} from '@/lib/api';
import {type TaskDeed, useTaskDeeds} from '@/stores/task-deeds';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {callsTo, type Seeded, seedTask} from '../testing/seed';
import {TaskDeeds} from './TaskDeeds';

/** What does them, on one page and then another. */
function Pages() {
  const [at, setAt] = useState(1);
  return (
    <>
      <button onClick={() => setAt(at + 1)}>Leave</button>
      <TaskDeeds key={at} />
    </>
  );
}

async function openDeeds(
  more: (b: FakeBackend, seeded: Seeded) => void = () => {},
) {
  let seeded!: Seeded;
  let task!: BoardTask;
  const {backend} = await renderComponent(async b => {
    seeded = await seedTask(b);
    more(b, seeded);
    [task] = (await b.api.tasks.board.listTasks({
      projectId: seeded.projectId,
    })) as [BoardTask];
    return <Pages />;
  });
  await expect.element(page.getByRole('button', {name: 'Leave'})).toBeVisible();
  const ask = (deed: TaskDeed) => useTaskDeeds.getState().ask(task, deed);
  return {backend, ask, ...seeded};
}

describe('TaskDeeds', () => {
  it('moves the task once, also when another page shows after', async () => {
    const {backend, ask, taskId, column} = await openDeeds();
    const moves = () => callsTo(backend, 'tasks.board.moveTask');

    ask({kind: 'move', to: column.review});
    await expect.poll(moves).toEqual([{taskId, to: column.review}]);
    await page.getByRole('button', {name: 'Leave'}).click();
    ask({kind: 'move', to: column.doing});

    await expect.poll(moves).toEqual([
      {taskId, to: column.review},
      {taskId, to: column.doing},
    ]);
  });

  it('says why a move was refused', async () => {
    const {ask, column} = await openDeeds((b, seeded) =>
      b.refusals.set(seeded.column.review, 'its tests must pass'),
    );

    ask({kind: 'move', to: column.review});

    await expect
      .element(
        page.getByRole('status').getByText(/^TUK-1 can.t move to Review/),
      )
      .toBeVisible();
  });

  it('says why an agent couldn’t go on', async () => {
    const {ask, buildId} = await openDeeds((b, {taskId}) => {
      b.addAgentSession(taskId);
      b.stopLoop(taskId, b.nodes.find(n => n.type === 'send')!.id);
      // The workflow lost it since.
      b.agents.splice(0);
    });

    ask({kind: 'continue', agentId: buildId});

    await expect
      .element(page.getByRole('status'))
      .toHaveTextContent(
        'The workflow no longer has the agent it was for. Move the task instead.',
      );
  });

  it('asks before it deletes, and restores without asking', async () => {
    const {backend, ask, taskId} = await openDeeds();
    ask({kind: 'delete'});
    await expect.element(page.getByText('Delete TUK-1?')).toBeVisible();
    await page.getByRole('button', {name: 'Keep it'}).click();
    expect(callsTo(backend, 'tasks.board.deleteTask')).toEqual([]);

    ask({kind: 'restore'});

    await expect
      .poll(() => backend.calls.filter(c => /restore/i.test(c.path)))
      .toEqual([
        {path: expect.stringMatching(/restoreTask$/), input: {id: taskId}},
      ]);
  });
});
