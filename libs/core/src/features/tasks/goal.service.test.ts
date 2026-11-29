import type {
  GoalRecord,
  GoalRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {BlankGoalError, GoalNotFoundError} from './goal.errors';
import {GoalService} from './goal.service';
import {TaskNotFoundError} from './task.errors';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const task: TaskRecord = {
  id: 't1',
  projectId: 'p1',
  number: 1,
  title: 'Sessions',
  goal: '',
  scope: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-1',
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
  // GoalService only uses these methods, so only those are mocked.
  const service = new GoalService({
    taskRepository: taskRepository as unknown as TaskRepository,
    goalRepository: goalRepository as unknown as GoalRepository,
  });
  return {service, goalRepository};
}

describe('goals', () => {
  it('adds them numbered, with the text trimmed, and lists them', async () => {
    const {service, goalRepository} = setup();

    const first = await service.addGoal('t1', ' Talk to the agent ');
    await service.addGoal('t1', 'Resume after restarts');

    expect(goalRepository.createGoal).toHaveBeenCalledWith({
      taskId: 't1',
      text: 'Talk to the agent',
    });
    expect(first).toMatchObject({number: 1, text: 'Talk to the agent'});
    expect((await service.listGoals('t1')).map(g => g.number)).toEqual([1, 2]);
  });

  it('changes one by number, trimmed, and removes one by number', async () => {
    const {service, goalRepository} = setup();
    await service.addGoal('t1', 'one');
    await service.addGoal('t1', 'two');

    await service.updateGoal('t1', 2, ' three ');
    await service.removeGoal('t1', 1);

    expect(goalRepository.updateGoal).toHaveBeenCalledWith('g2', {
      text: 'three',
    });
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
    await expect(service.updateGoal('t1', 1, '')).rejects.toStrictEqual(
      new BlankGoalError(),
    );
    await expect(service.updateGoal('t1', 5, 'x')).rejects.toStrictEqual(
      new GoalNotFoundError(5),
    );
    await expect(service.removeGoal('t1', 5)).rejects.toStrictEqual(
      new GoalNotFoundError(5),
    );
    expect(goalRepository.createGoal).toHaveBeenCalledOnce();
    expect(goalRepository.updateGoal).not.toHaveBeenCalled();
    expect(goalRepository.deleteGoal).not.toHaveBeenCalled();
  });
});
