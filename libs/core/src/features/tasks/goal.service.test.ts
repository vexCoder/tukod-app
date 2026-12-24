import type {
  GoalRecord,
  GoalRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {BlankGoalError, GoalNotFoundError} from './goal.errors';
import type {BoardEvents} from '../boards/board-events';
import {GoalService} from './goal.service';
import {TaskNotFoundError} from './task.errors';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-1',
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'todo',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  ...stamped,
};

/** Mocks that answer the way the real repositories do: `t1` is the only task. */
function setup() {
  let goals: GoalRecord[] = [];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const goalRepository = {
    createGoal: vi
      .fn<GoalRepository['createGoal']>()
      .mockImplementation(input => {
        const created = {
          id: `g${goals.length + 1}`,
          ...input,
          number: goals.length + 1,
          ...stamped,
        };
        goals.push(created);
        return Promise.resolve(created);
      }),
    getGoalByNumber: vi
      .fn<GoalRepository['getGoalByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          goals.find(g => g.taskId === taskId && g.number === number) ?? null,
        ),
      ),
    listGoalsByTask: vi
      .fn<GoalRepository['listGoalsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(goals.filter(g => g.taskId === taskId)),
      ),
    updateGoal: vi
      .fn<GoalRepository['updateGoal']>()
      .mockImplementation((id, changes) => {
        goals = goals.map(g => (g.id === id ? {...g, ...changes} : g));
        return Promise.resolve(true);
      }),
    deleteGoal: vi.fn<GoalRepository['deleteGoal']>().mockImplementation(id => {
      goals = goals.filter(g => g.id !== id);
      return Promise.resolve(true);
    }),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // GoalService only uses these methods, so only those are mocked.
  const service = new GoalService({
    taskRepository: taskRepository as unknown as TaskRepository,
    goalRepository: goalRepository as unknown as GoalRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    boardEvents,
    service,
    goalRepository,
  };
}

describe('goals', () => {
  it('adds them numbered, with the text and description trimmed, and lists them', async () => {
    const {service, goalRepository} = setup();

    const first = await service.addGoal(
      't1',
      ' Talk to the agent ',
      ' Over ACP, as a session that resumes ',
    );
    await service.addGoal('t1', 'Resume after restarts');

    expect(goalRepository.createGoal.mock.calls).toEqual([
      [
        {
          taskId: 't1',
          text: 'Talk to the agent',
          description: 'Over ACP, as a session that resumes',
        },
      ],
      [{taskId: 't1', text: 'Resume after restarts', description: ''}],
    ]);
    expect(first).toMatchObject({number: 1, text: 'Talk to the agent'});
    expect((await service.listGoals('t1')).map(g => g.number)).toEqual([1, 2]);
  });

  it('changes only what is given of one, by number, trimmed, and removes one by number', async () => {
    const {service, goalRepository} = setup();
    await service.addGoal('t1', 'one');
    await service.addGoal('t1', 'two');

    await service.updateGoal('t1', 2, {text: ' three '});
    await service.updateGoal('t1', 2, {description: ' Why it matters '});
    await service.removeGoal('t1', 1);

    expect(goalRepository.updateGoal.mock.calls).toEqual([
      ['g2', {text: 'three'}],
      ['g2', {description: 'Why it matters'}],
    ]);
    expect(goalRepository.deleteGoal).toHaveBeenCalledWith('g1');
    expect((await service.listGoals('t1')).map(g => g.text)).toEqual(['three']);
  });

  it('refuses a blank goal, a missing task, or a number it lacks', async () => {
    const {service, goalRepository} = setup();
    await service.addGoal('t1', 'one');

    await expect(service.addGoal('t1', ' ')).rejects.toStrictEqual(
      new BlankGoalError(),
    );
    await expect(service.addGoal('nope', 'x')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
    await expect(service.updateGoal('t1', 1, {text: ''})).rejects.toStrictEqual(
      new BlankGoalError(),
    );
    await expect(
      service.updateGoal('t1', 5, {text: 'x'}),
    ).rejects.toStrictEqual(new GoalNotFoundError(5));
    await expect(service.removeGoal('t1', 5)).rejects.toStrictEqual(
      new GoalNotFoundError(5),
    );
    expect(goalRepository.createGoal).toHaveBeenCalledOnce();
    expect(goalRepository.updateGoal).not.toHaveBeenCalled();
    expect(goalRepository.deleteGoal).not.toHaveBeenCalled();
  });
});

it('tells the boards each time one is added, changed or removed, once it is saved', async () => {
  const {service, boardEvents} = setup();
  const seen: number[] = [];
  boardEvents.changed.mockImplementation(() => {
    void service.listGoals('t1').then(all => seen.push(all.length));
  });

  await service.addGoal('t1', 'It works');
  await service.updateGoal('t1', 1, {description: 'All of it.'});
  await service.removeGoal('t1', 1);

  expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1'], ['t1']]);
  await vi.waitFor(() => expect(seen).toEqual([1, 1, 0]));
  await expect(service.removeGoal('t1', 9)).rejects.toStrictEqual(
    new GoalNotFoundError(9),
  );
  expect(boardEvents.changed).toHaveBeenCalledTimes(3);
});
