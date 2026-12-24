import type {
  LabelRepository,
  ProjectRepository,
  TaskNeed,
  TaskRecord,
  TaskRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import type {WorkflowService} from '../workflows/workflow.service';
import {TaskLinkService} from './task-link.service';
import {
  NeedsItselfError,
  TaskNotFoundError,
  WaitsForItError,
} from './task.errors';

const now = new Date('2026-12-01T10:00:00Z');

const task = (
  number: number,
  changes: Partial<TaskRecord> = {},
): TaskRecord => ({
  id: `t${number}`,
  projectId: 'p1',
  number,
  title: `Task ${number}`,
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: null,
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
  createdAt: now,
  updatedAt: now,
  ...changes,
});

/** `p1` has these tasks and needs; `p2` has t99. Its board is Todo, then Doing. */
function setup(tasks: TaskRecord[], needs: TaskNeed[] = []) {
  const all = [...tasks, task(99, {projectId: 'p2'})];
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(all.find(t => t.id === id) ?? null),
      ),
    listTasksByProject: vi
      .fn<TaskRepository['listTasksByProject']>()
      .mockImplementation(id =>
        Promise.resolve(all.filter(t => t.projectId === id)),
      ),
    listNeedsByProject: vi
      .fn<TaskRepository['listNeedsByProject']>()
      .mockResolvedValue(needs),
    setNeeds: vi.fn<TaskRepository['setNeeds']>().mockResolvedValue(),
  };
  const service = new TaskLinkService({
    projectRepository: {
      getProject: vi.fn<ProjectRepository['getProject']>().mockResolvedValue({
        id: 'p1',
        name: 'tukod',
        key: 'TUK',
        path: '/repo',
        folders: [],
        baseBranch: 'dev',
        workflowId: 'wf1',
        createdAt: now,
        updatedAt: now,
      }),
    },
    taskRepository,
    workItemRepository: {
      listTaskLabelsByProject: vi
        .fn<WorkItemRepository['listTaskLabelsByProject']>()
        .mockResolvedValue([
          {taskId: 't1', labelId: 'l1'},
          {taskId: 't4', labelId: 'l1'},
        ]),
    },
    labelRepository: {
      listLabelsByProject: vi
        .fn<LabelRepository['listLabelsByProject']>()
        .mockResolvedValue([
          {
            id: 'l1',
            projectId: 'p1',
            name: 'billing',
            createdAt: now,
            updatedAt: now,
          },
        ]),
    },
    workflowService: {
      columnsOf: vi.fn<WorkflowService['columnsOf']>().mockResolvedValue(
        (['unstarted', 'started'] as const).map((category, at) => ({
          id: ['todo', 'doing'][at]!,
          workflowId: 'wf1',
          name: ['Todo', 'Doing'][at]!,
          category,
          color: 'gray',
          position: at + 1,
          createdAt: now,
          updatedAt: now,
        })),
      ),
    },
  });
  return {service, taskRepository};
}

const linked = (number: number, columnId = 'todo') => ({
  id: `t${number}`,
  key: `TUK-${number}`,
  title: `Task ${number}`,
  status: columnId === 'doing' ? 'in_progress' : 'planning',
  columnId,
});

describe('linksOf', () => {
  it('is what the task needs, what waits for it, and what tukod found, each only once', async () => {
    const {service} = setup(
      [
        task(1, {overview: '#TUK-2 #TUK-3 #TUK-5'}),
        task(2, {columnId: 'doing'}),
        task(3),
        task(4),
        task(5),
      ],
      [
        {taskId: 't1', needsId: 't2'},
        {taskId: 't3', needsId: 't1'},
        {taskId: 't4', needsId: 't5'},
      ],
    );

    expect(await service.linksOf('t1')).toEqual({
      needs: [linked(2, 'doing')],
      waitedBy: [linked(3)],
      related: [
        {...linked(5), why: 'Tagged in the overview'},
        {...linked(4), why: 'Both about billing'},
      ],
    });
  });

  it('is refused for a task that does not exist', async () => {
    const {service} = setup([task(1)]);
    await expect(service.linksOf('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });
});

describe('setNeeds', () => {
  it('saves them in the order given, each once', async () => {
    const {service, taskRepository} = setup([task(1), task(2), task(3)]);

    await service.setNeeds('t1', ['t3', 't2', 't3']);
    expect(taskRepository.setNeeds).toHaveBeenCalledWith('t1', ['t3', 't2']);
    await service.setNeeds('t1', []);
    expect(taskRepository.setNeeds).toHaveBeenLastCalledWith('t1', []);
  });

  it("refuses itself, another project's task, and one that waits for it, through others too", async () => {
    const {service, taskRepository} = setup(
      [task(1), task(2), task(3)],
      [
        {taskId: 't3', needsId: 't2'},
        {taskId: 't2', needsId: 't1'},
      ],
    );

    await expect(service.setNeeds('t1', ['t1'])).rejects.toStrictEqual(
      new NeedsItselfError(),
    );
    await expect(service.setNeeds('t1', ['t99'])).rejects.toStrictEqual(
      new TaskNotFoundError('t99'),
    );
    await expect(service.setNeeds('t1', ['t2'])).rejects.toStrictEqual(
      new WaitsForItError('TUK-2'),
    );
    await expect(service.setNeeds('t1', ['t3'])).rejects.toStrictEqual(
      new WaitsForItError('TUK-3'),
    );
    expect(taskRepository.setNeeds).not.toHaveBeenCalled();
    // The other way round is fine: it only says it again.
    await service.setNeeds('t3', ['t1', 't2']);
    expect(taskRepository.setNeeds).toHaveBeenCalledWith('t3', ['t1', 't2']);
  });

  it('is refused for a task that does not exist', async () => {
    const {service} = setup([task(1)]);
    await expect(service.setNeeds('nope', ['t1'])).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });
});

describe('checkNeeds', () => {
  it("lets a task not made yet need any of the project's, and no other", async () => {
    const {service} = setup([task(1)], [{taskId: 't1', needsId: 't1'}]);

    await service.checkNeeds('p1', null, ['t1']);
    await expect(service.checkNeeds('p1', null, ['t99'])).rejects.toStrictEqual(
      new TaskNotFoundError('t99'),
    );
  });
});
