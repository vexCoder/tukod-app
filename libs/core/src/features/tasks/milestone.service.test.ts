import type {
  MilestoneRecord,
  MilestoneRepository,
  TaskRecord,
  TaskRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {
  BlankMilestoneTitleError,
  MilestoneNotFoundError,
} from './milestone.errors';
import type {BoardEvents} from '../boards/board-events';
import {MilestoneService} from './milestone.service';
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
  let milestones: MilestoneRecord[] = [];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const milestoneRepository = {
    createMilestone: vi
      .fn<MilestoneRepository['createMilestone']>()
      .mockImplementation(input => {
        const created = {
          id: `m${milestones.length + 1}`,
          ...input,
          number: milestones.length + 1,
          ...stamped,
        };
        milestones.push(created);
        return Promise.resolve(created);
      }),
    getMilestoneByNumber: vi
      .fn<MilestoneRepository['getMilestoneByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          milestones.find(m => m.taskId === taskId && m.number === number) ??
            null,
        ),
      ),
    listMilestonesByTask: vi
      .fn<MilestoneRepository['listMilestonesByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(milestones.filter(m => m.taskId === taskId)),
      ),
    updateMilestone: vi
      .fn<MilestoneRepository['updateMilestone']>()
      .mockImplementation((id, changes) => {
        milestones = milestones.map(m =>
          m.id === id ? {...m, ...changes} : m,
        );
        return Promise.resolve(true);
      }),
    deleteMilestone: vi
      .fn<MilestoneRepository['deleteMilestone']>()
      .mockImplementation(id => {
        milestones = milestones.filter(m => m.id !== id);
        return Promise.resolve(true);
      }),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // MilestoneService only uses these methods, so only those are mocked.
  const service = new MilestoneService({
    taskRepository: taskRepository as unknown as TaskRepository,
    milestoneRepository: milestoneRepository as unknown as MilestoneRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    boardEvents,
    service,
    milestoneRepository,
  };
}

describe('milestones', () => {
  it('adds them numbered, with the title and description trimmed, and lists them', async () => {
    const {service, milestoneRepository} = setup();

    const first = await service.addMilestone(
      't1',
      ' Backend ',
      ' The tables and the service over them ',
    );
    await service.addMilestone('t1', 'UI');

    expect(milestoneRepository.createMilestone.mock.calls).toEqual([
      [
        {
          taskId: 't1',
          title: 'Backend',
          description: 'The tables and the service over them',
        },
      ],
      [{taskId: 't1', title: 'UI', description: ''}],
    ]);
    expect(first).toMatchObject({number: 1, title: 'Backend'});
    expect(
      (await service.listMilestones('t1')).map(m => [m.number, m.title]),
    ).toEqual([
      [1, 'Backend'],
      [2, 'UI'],
    ]);
  });

  it('changes only what is given of one, by number, trimmed', async () => {
    const {service, milestoneRepository} = setup();
    await service.addMilestone('t1', 'Backend');

    await service.updateMilestone('t1', 1, {title: ' Server '});
    await service.updateMilestone('t1', 1, {description: ' The tables '});
    await service.updateMilestone('t1', 1, {description: ''});

    expect(milestoneRepository.updateMilestone.mock.calls).toEqual([
      ['m1', {title: 'Server'}],
      ['m1', {description: 'The tables'}],
      ['m1', {description: ''}],
    ]);
  });

  it('removes one by number', async () => {
    const {service, milestoneRepository} = setup();
    await service.addMilestone('t1', 'Backend');

    await service.removeMilestone('t1', 1);

    expect(milestoneRepository.deleteMilestone).toHaveBeenCalledWith('m1');
    expect(await service.listMilestones('t1')).toEqual([]);
  });

  it('refuses a blank title, a missing task, or a number it lacks', async () => {
    const {service, milestoneRepository} = setup();
    await service.addMilestone('t1', 'Backend');

    await expect(service.addMilestone('t1', ' ')).rejects.toStrictEqual(
      new BlankMilestoneTitleError(),
    );
    await expect(service.addMilestone('nope', 'x')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
    await expect(
      service.updateMilestone('t1', 1, {title: ' '}),
    ).rejects.toStrictEqual(new BlankMilestoneTitleError());
    await expect(
      service.updateMilestone('t1', 2, {title: 'x'}),
    ).rejects.toStrictEqual(new MilestoneNotFoundError(2));
    await expect(service.removeMilestone('t1', 2)).rejects.toStrictEqual(
      new MilestoneNotFoundError(2),
    );
    expect(milestoneRepository.createMilestone).toHaveBeenCalledOnce();
    expect(milestoneRepository.updateMilestone).not.toHaveBeenCalled();
    expect(milestoneRepository.deleteMilestone).not.toHaveBeenCalled();
  });
});

it('tells the boards each time one is added, changed or removed, once it is saved', async () => {
  const {service, boardEvents} = setup();
  const seen: number[] = [];
  boardEvents.changed.mockImplementation(() => {
    void service.listMilestones('t1').then(all => seen.push(all.length));
  });

  await service.addMilestone('t1', 'Schema');
  await service.updateMilestone('t1', 1, {description: 'All of it.'});
  await service.removeMilestone('t1', 1);

  expect(boardEvents.changed.mock.calls).toEqual([['t1'], ['t1'], ['t1']]);
  await vi.waitFor(() => expect(seen).toEqual([1, 1, 0]));
  await expect(service.removeMilestone('t1', 9)).rejects.toStrictEqual(
    new MilestoneNotFoundError(9),
  );
  expect(boardEvents.changed).toHaveBeenCalledTimes(3);
});
