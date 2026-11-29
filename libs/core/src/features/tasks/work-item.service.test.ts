import type {
  ColumnCategory,
  ColumnRecord,
  GoalRecord,
  GoalRepository,
  MilestoneRecord,
  MilestoneRepository,
  QuestionRecord,
  QuestionRepository,
  TagRecord,
  TagRepository,
  TaskRecord,
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {BoardEvents} from '../boards/board-events';
import {TagNotFoundError} from '../projects/tag.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {GoalNotFoundError} from './goal.errors';
import {MilestoneNotFoundError} from './milestone.errors';
import {QuestionNotFoundError} from './question.errors';
import {TaskNotFoundError} from './task.errors';
import {
  BlankWorkItemTitleError,
  WorkItemNotFoundError,
} from './work-item.errors';
import {WorkItemService} from './work-item.service';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));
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

const column = (
  id: string,
  category: ColumnCategory,
  position: number,
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name: id,
  position,
  x: 0,
  y: 0,
  kind: 'manual',
  category,
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
});

/** The first column has started, so the first one that hasn't is second. */
const columns: ColumnRecord[] = [
  column('triage', 'started', 1),
  column('todo', 'unstarted', 2),
  column('doing', 'started', 3),
  column('done', 'done', 4),
];

const milestones: MilestoneRecord[] = [
  {id: 'm1', taskId: 't1', number: 1, title: 'Backend', ...stamped},
];

const goals: GoalRecord[] = [1, 2].map(number => ({
  id: `g${number}`,
  taskId: 't1',
  number,
  text: `goal ${number}`,
  ...stamped,
}));

/** Q1 has no answer yet; Q2 has one. */
const questions: QuestionRecord[] = [1, 2].map(number => ({
  id: `q${number}`,
  taskId: 't1',
  number,
  text: `question ${number}`,
  options: [],
  customAnswer: number === 2 ? 'yes' : null,
  multiple: false,
  chosenOptions: [],
  answeredAt: number === 2 ? now : null,
  ...stamped,
}));

const tags: TagRecord[] = [
  {id: 'db', projectId: 'p1', name: 'db', ...stamped},
  {id: 'ui', projectId: 'p1', name: 'ui', ...stamped},
  {id: 'theirs', projectId: 'p2', name: 'db', ...stamped},
];

/**
 * Mocks that answer the way the real ones do: `t1` is the only task, on a
 * board of `board`, with M1, G1, G2, Q1 (unanswered) and Q2. Board events
 * are only noted.
 */
function setup(board: ColumnRecord[] = columns) {
  let items: WorkItemRecord[] = [];
  const byNumber =
    <T extends {taskId: string; number: number}>(list: T[]) =>
    (taskId: string, number: number) =>
      Promise.resolve(
        list.find(x => x.taskId === taskId && x.number === number) ?? null,
      );
  const taskRepository = {
    getTask: vi
      .fn<TaskRepository['getTask']>()
      .mockImplementation(id => Promise.resolve(id === 't1' ? task : null)),
  };
  const workItemRepository = {
    createWorkItem: vi
      .fn<WorkItemRepository['createWorkItem']>()
      .mockImplementation(input => {
        const created: WorkItemRecord = {
          id: `w${items.length + 1}`,
          ...input,
          number: items.length + 1,
          approvedAt: null,
          outcome: null,
          pendingTransitionId: null,
          ...stamped,
        };
        items.push(created);
        return Promise.resolve(created);
      }),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) => byNumber(items)(taskId, number)),
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(items.filter(i => i.taskId === taskId)),
      ),
    updateWorkItem: vi
      .fn<WorkItemRepository['updateWorkItem']>()
      .mockImplementation((id, changes) => {
        items = items.map(i => (i.id === id ? {...i, ...changes} : i));
        return Promise.resolve(items.some(i => i.id === id));
      }),
    deleteWorkItem: vi
      .fn<WorkItemRepository['deleteWorkItem']>()
      .mockImplementation(id => {
        items = items.filter(i => i.id !== id);
        return Promise.resolve(true);
      }),
  };
  const workflowService = {
    listBoardColumns: vi
      .fn<WorkflowService['listBoardColumns']>()
      .mockImplementation(taskId =>
        Promise.resolve(taskId === 't1' ? board : []),
      ),
  };
  const milestoneRepository = {
    getMilestoneByNumber: vi
      .fn<MilestoneRepository['getMilestoneByNumber']>()
      .mockImplementation(byNumber(milestones)),
  };
  const goalRepository = {
    getGoalByNumber: vi
      .fn<GoalRepository['getGoalByNumber']>()
      .mockImplementation(byNumber(goals)),
  };
  const questionRepository = {
    getQuestionByNumber: vi
      .fn<QuestionRepository['getQuestionByNumber']>()
      .mockImplementation(byNumber(questions)),
    listQuestionsByTask: vi
      .fn<QuestionRepository['listQuestionsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(questions.filter(q => q.taskId === taskId)),
      ),
  };
  const tagRepository = {
    getTag: vi
      .fn<TagRepository['getTag']>()
      .mockImplementation(id =>
        Promise.resolve(tags.find(t => t.id === id) ?? null),
      ),
  };
  const boardEvents = {changed: vi.fn<BoardEvents['changed']>()};
  // WorkItemService only uses these methods, so only those are mocked.
  const service = new WorkItemService({
    taskRepository: taskRepository as unknown as TaskRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    workflowService: workflowService as unknown as WorkflowService,
    milestoneRepository: milestoneRepository as unknown as MilestoneRepository,
    goalRepository: goalRepository as unknown as GoalRepository,
    questionRepository: questionRepository as unknown as QuestionRepository,
    tagRepository: tagRepository as unknown as TagRepository,
    boardEvents: boardEvents as unknown as BoardEvents,
  });
  return {
    service,
    workItemRepository,
    workflowService,
    boardEvents,
    items: () => items,
  };
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('addWorkItem', () => {
  it("adds it in the board's first column that hasn't started, with its links as the task's own ids", async () => {
    const {service, workItemRepository, workflowService} = setup();

    const item = await service.addWorkItem('t1', {
      title: ' Schema ',
      description: ' The tables ',
      milestone: 1,
      goals: [2, 1, 2],
      questions: [1],
      tagIds: ['ui', 'db', 'ui'],
    });

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: 'The tables',
      columnId: 'todo',
      milestoneId: 'm1',
      goalIds: ['g2', 'g1'],
      questionIds: ['q1'],
      tagIds: ['ui', 'db'],
    });
    expect(item).toMatchObject({number: 1, columnId: 'todo'});
    expect(workflowService.listBoardColumns).toHaveBeenCalledWith('t1');
  });

  it("puts it in the board's first column when every column has started", async () => {
    const {service, workItemRepository} = setup([
      column('doing', 'started', 1),
      column('done', 'done', 2),
    ]);

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({columnId: 'doing'}),
    );
  });

  it('puts it in no column while the board has none', async () => {
    const {service, workItemRepository} = setup([]);

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith(
      expect.objectContaining({columnId: null}),
    );
  });

  it('starts with no links when none are given', async () => {
    const {service, workItemRepository} = setup();

    await service.addWorkItem('t1', {title: 'Schema'});

    expect(workItemRepository.createWorkItem).toHaveBeenCalledWith({
      taskId: 't1',
      title: 'Schema',
      description: '',
      columnId: 'todo',
      milestoneId: null,
      goalIds: [],
      questionIds: [],
      tagIds: [],
    });
  });

  it("refuses a blank title, a missing task, or a link that isn't the task's", async () => {
    const {service, workItemRepository} = setup();
    const add = (input: Parameters<WorkItemService['addWorkItem']>[1]) =>
      service.addWorkItem('t1', input);

    await expect(add({title: ' '})).rejects.toStrictEqual(
      new BlankWorkItemTitleError(),
    );
    await expect(
      service.addWorkItem('nope', {title: 'x'}),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
    await expect(add({title: 'x', milestone: 2})).rejects.toStrictEqual(
      new MilestoneNotFoundError(2),
    );
    await expect(add({title: 'x', goals: [1, 3]})).rejects.toStrictEqual(
      new GoalNotFoundError(3),
    );
    await expect(add({title: 'x', questions: [4]})).rejects.toStrictEqual(
      new QuestionNotFoundError(4),
    );
    await expect(add({title: 'x', tagIds: ['theirs']})).rejects.toStrictEqual(
      new TagNotFoundError('theirs'),
    );
    expect(workItemRepository.createWorkItem).not.toHaveBeenCalled();
  });
});

describe("the task's board", () => {
  it('hears of each work item added, changed, approved, unapproved or removed, after it is saved', async () => {
    const {service, boardEvents, workItemRepository} = setup();
    const told = () => boardEvents.changed.mock.calls.length;

    await service.addWorkItem('t1', {title: 'Schema'});
    expect(boardEvents.changed.mock.calls).toEqual([['t1']]);
    expect(
      (workItemRepository.createWorkItem.mock.invocationCallOrder[0] ?? 0) <
        (boardEvents.changed.mock.invocationCallOrder[0] ?? 0),
    ).toBe(true);
    await service.updateWorkItem('t1', 1, {title: 'Tables'});
    expect(told()).toBe(2);
    await service.approveWorkItem('t1', 1);
    expect(told()).toBe(3);
    await service.unapproveWorkItem('t1', 1);
    expect(told()).toBe(4);
    await service.removeWorkItem('t1', 1);
    expect(boardEvents.changed.mock.calls).toEqual([
      ['t1'],
      ['t1'],
      ['t1'],
      ['t1'],
      ['t1'],
    ]);
  });

  it('hears nothing of what is refused, or of an approval kept', async () => {
    const {service, boardEvents} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});
    await service.approveWorkItem('t1', 1);
    boardEvents.changed.mockClear();

    await service.approveWorkItem('t1', 1);
    await expect(service.addWorkItem('t1', {title: ' '})).rejects.toStrictEqual(
      new BlankWorkItemTitleError(),
    );
    await expect(
      service.updateWorkItem('t1', 9, {title: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    await expect(service.removeWorkItem('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );

    expect(boardEvents.changed).not.toHaveBeenCalled();
  });
});

describe('updateWorkItem', () => {
  it('changes only what is given, and clears the milestone with null', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {
      title: 'Schema',
      milestone: 1,
      goals: [1],
    });

    await service.updateWorkItem('t1', 1, {
      description: ' Two tables ',
      milestone: null,
      goals: [],
      tagIds: ['db'],
    });

    expect(workItemRepository.updateWorkItem).toHaveBeenCalledWith('w1', {
      description: 'Two tables',
      milestoneId: null,
      goalIds: [],
      tagIds: ['db'],
    });
  });

  it('refuses a work item it lacks, or a blank title', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});

    await expect(
      service.updateWorkItem('t1', 2, {title: 'x'}),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(2));
    await expect(
      service.updateWorkItem('t1', 1, {title: ''}),
    ).rejects.toStrictEqual(new BlankWorkItemTitleError());
    expect(workItemRepository.updateWorkItem).not.toHaveBeenCalled();
  });
});

describe('approval and removal', () => {
  it('approves now, keeps the first approval, and takes it back', async () => {
    const {service, items, workItemRepository} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});

    await service.approveWorkItem('t1', 1);
    vi.setSystemTime(new Date(now.getTime() + 60_000));
    await service.approveWorkItem('t1', 1);
    expect(items()[0]?.approvedAt).toEqual(now);
    expect(workItemRepository.updateWorkItem).toHaveBeenCalledOnce();

    await service.unapproveWorkItem('t1', 1);
    expect(items()[0]?.approvedAt).toBeNull();
  });

  it('removes a work item by number', async () => {
    const {service, workItemRepository} = setup();
    await service.addWorkItem('t1', {title: 'Schema'});
    await service.addWorkItem('t1', {title: 'Service'});

    await service.removeWorkItem('t1', 1);

    expect(workItemRepository.deleteWorkItem).toHaveBeenCalledWith('w1');
    expect((await service.listWorkItems('t1')).map(i => i.title)).toEqual([
      'Service',
    ]);
    await expect(service.removeWorkItem('t1', 1)).rejects.toStrictEqual(
      new WorkItemNotFoundError(1),
    );
  });
});
