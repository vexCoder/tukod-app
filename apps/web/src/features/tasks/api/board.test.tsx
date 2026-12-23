import {useQuery} from '@tanstack/react-query';
import {useEffect} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import type {MoveOutcome} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, callsTo, type Seeded, seedTask} from '../testing/seed';
import {
  useBoardTasks,
  useMoveChecks,
  useMoveTask,
  useUseWorkflow,
  useWatchBoard,
} from './board';

/** Runs a hook, and tells what it gives each time it does. */
function Probe<T>({useIt, tell}: {useIt: () => T; tell: (given: T) => void}) {
  const given = useIt();
  useEffect(() => tell(given));
  return null;
}

/** A hook over TUK-1 in To do, with one work item, once `seed` has set it up. */
async function mount<T>(
  useIt: (seeded: Seeded) => T,
  seed?: (b: FakeBackend, seeded: Seeded) => unknown,
) {
  let seeded!: Seeded;
  const result = {} as {current: T};
  const {backend} = await renderComponent(async backend => {
    seeded = await seedTask(backend);
    await addItem(backend, seeded, 'Google client');
    await seed?.(backend, seeded);
    return (
      <Probe
        useIt={() => useIt(seeded)}
        tell={given => {
          result.current = given;
        }}
      />
    );
  });
  await expect.poll(() => result.current).toBeTruthy();
  return {backend, ...seeded, result};
}

/** An answer the test gives when it likes. */
function later<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return {promise, resolve, reject};
}

/** Its one work item is done, so no move of it is blocked. */
const finished = (b: FakeBackend, {taskId}: Seeded) =>
  b.changeWorkItem(taskId, 1, {status: 'done'});

describe('useMoveTask', () => {
  const useMoving = ({projectId}: Seeded) => ({
    move: useMoveTask(projectId),
    columnId: useBoardTasks(projectId).data[0]?.columnId,
  });

  it('puts the card in the column at once, before the board answers', async () => {
    const {backend, result, taskId, column} = await mount(useMoving, finished);
    const answer = later<MoveOutcome>();
    const {moveTask} = backend.api.tasks.board;
    backend.api.tasks.board.moveTask = async input => {
      await answer.promise;
      return moveTask(input);
    };

    result.current.move.mutate({taskId, to: column.review});

    await expect.poll(() => result.current.columnId).toBe(column.review);
    expect(backend.tasks[0]!.columnId).toBe(column.todo);
    answer.resolve({moved: true, columnId: column.review, refusal: null});
    await expect.poll(() => result.current.move.isSuccess).toBe(true);
    expect(result.current.columnId).toBe(column.review);
    expect(backend.tasks[0]!.columnId).toBe(column.review);
  });

  it('puts it back where it was when the workflow refuses, or the move fails', async () => {
    const {backend, result, taskId, column} = await mount(useMoving);
    const refused = later<MoveOutcome>();
    backend.api.tasks.board.moveTask = () => refused.promise;

    result.current.move.mutate({taskId, to: column.doing});
    await expect.poll(() => result.current.columnId).toBe(column.doing);
    refused.resolve({
      moved: false,
      columnId: column.todo,
      refusal: '3 at a time',
    });
    await expect.poll(() => result.current.columnId).toBe(column.todo);

    const failed = later<MoveOutcome>();
    backend.api.tasks.board.moveTask = () => failed.promise;
    // Asking again wouldn't tell: only the move itself puts it back.
    backend.api.tasks.board.listTasks = () => new Promise(() => {});
    result.current.move.mutate({taskId, to: column.doing});
    await expect.poll(() => result.current.columnId).toBe(column.doing);
    failed.reject(new Error('The database is locked.'));
    await expect.poll(() => result.current.columnId).toBe(column.todo);
  });
});

describe('useWatchBoard', () => {
  /** The board watched, with the diffs of both its tasks on screen. */
  const useWatching = ({projectId}: Seeded) => {
    useWatchBoard(projectId);
    const trpc = useTRPC();
    const {data: tasks} = useBoardTasks(projectId);
    useQuery(trpc.tasks.taskDiff.queryOptions({id: tasks[0]!.id}));
    useQuery(trpc.tasks.taskDiff.queryOptions({id: tasks[1]!.id}));
    return {items: tasks.map(t => t.workItems.map(i => i.status))};
  };

  it('shows what the board tells, and asks again only for what changed: that task’s diff', async () => {
    let second = '';
    const {backend, result, taskId} = await mount(
      useWatching,
      async (b, {projectId}) => {
        const {id} = await b.api.tasks.createTask({
          projectId,
          title: 'Short links',
          type: 'feat',
        });
        second = id;
      },
    );
    await expect
      .poll(() => callsTo(backend, 'tasks.taskDiff'))
      .toEqual([{id: taskId}, {id: second}]);
    await expect
      .poll(() => callsTo(backend, 'tasks.board.watchBoard'))
      .toHaveLength(1);

    backend.startItem(taskId, 1);

    await expect.poll(() => result.current.items).toEqual([['active'], []]);
    await expect
      .poll(() => callsTo(backend, 'tasks.taskDiff').slice(2))
      .toContainEqual({id: taskId});
    expect(callsTo(backend, 'tasks.taskDiff').slice(2)).not.toContainEqual({
      id: second,
    });
    // The stream brings the tasks themselves.
    expect(callsTo(backend, 'tasks.board.listTasks')).toHaveLength(1);
  });

  it('shows a goal and a milestone an agent adds, as soon as it adds them', async () => {
    const {backend, result, taskId} = await mount(({projectId, taskId}) => {
      useWatchBoard(projectId);
      const trpc = useTRPC();
      const goals = useQuery(trpc.tasks.goals.listGoals.queryOptions({taskId}));
      const milestones = useQuery(
        trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
      );
      return {
        goals: goals.data?.map(g => g.text),
        milestones: milestones.data?.map(m => m.title),
      };
    });
    await expect
      .poll(() => result.current)
      .toEqual({goals: [], milestones: []});
    await expect
      .poll(() => callsTo(backend, 'tasks.board.watchBoard'))
      .toHaveLength(1);

    await backend.api.tasks.goals.addGoal({taskId, text: 'Links open'});
    await backend.api.tasks.milestones.addMilestone({taskId, title: 'Schema'});

    await expect
      .poll(() => result.current)
      .toEqual({goals: ['Links open'], milestones: ['Schema']});
  });
});

describe('useMoveChecks', () => {
  it('asks afresh each time which columns would refuse the task, and why', async () => {
    const {backend, result, taskId, column} = await mount(
      () => useMoveChecks(),
      finished,
    );
    const goes = {
      [column.todo]: null,
      [column.doing]: null,
      [column.review]: null,
      [column.done]: null,
    };

    expect(await result.current(taskId)).toEqual(goes);
    backend.refusals.set(column.review, '3 at a time');

    expect(await result.current(taskId)).toEqual({
      ...goes,
      [column.review]: '3 at a time',
    });
  });
});

describe('useUseWorkflow', () => {
  it('puts the project’s tasks in the new workflow’s columns', async () => {
    const {backend, result, projectId} = await mount(({projectId}: Seeded) => ({
      use: useUseWorkflow(projectId),
      columnId: useBoardTasks(projectId).data[0]?.columnId,
    }));
    const other = backend.seedWorkflow('Build and review');
    const todo = other.columns.find(c => c.name === 'To do')!.id;

    result.current.use.mutate({projectId, workflowId: other.workflow.id});

    await expect.poll(() => result.current.columnId).toBe(todo);
    expect(callsTo(backend, 'tasks.board.useWorkflow')).toEqual([
      {projectId, workflowId: other.workflow.id},
    ]);
  });
});
