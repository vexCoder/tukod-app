import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  answerText,
  ProjectNotFoundError,
  TagNotFoundError,
  TaskNotFoundError,
} from '../src/index';
import {servicesFor} from './services';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db);
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: '/work/tukod',
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await db.close();
  vi.useRealTimers();
});

/** The status of the task, as the app shows it. */
const statusOf = async (taskId: string) =>
  (await services.taskService.getTask(taskId))?.status;

describe('a task', () => {
  it('is planned with questions, milestones, goals and work items, and moves along its board', async () => {
    const {
      taskService,
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      boardService,
    } = services;
    const simple = await workflowService.createWorkflow('Simple');
    const todo = await workflowService.addColumn(simple.id, {
      name: 'Todo',
      category: 'unstarted',
    });
    const doing = await workflowService.addColumn(simple.id, {name: 'Doing'});
    const done = await workflowService.addColumn(simple.id, {
      name: 'Done',
      category: 'done',
    });
    await workflowService.addTransition(simple.id, {
      fromColumnId: todo.id,
      toColumnId: doing.id,
      name: 'Start',
    });
    await workflowService.addTransition(simple.id, {
      fromColumnId: doing.id,
      toColumnId: done.id,
      name: 'Finish',
    });
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
      goal: 'Talk to the agent',
      scope: 'No UI',
    });
    const board = await workflowService.getBoard(task.id);
    const column = (name: string) =>
      board?.columns.find(c => c.name === name)?.id;
    const way = (name: string) =>
      board?.transitions.find(t => t.name === name)?.id as string;
    const question = await questionService.askQuestion(task.id, {
      text: 'Which tables?',
      options: [{label: 'facts'}, {label: 'tags'}, {label: 'tasks'}],
      multiple: true,
    });
    await milestoneService.addMilestone(task.id, 'Backend');
    await goalService.addGoal(task.id, 'Talk to the agent');
    const schema = await workItemService.addWorkItem(task.id, {
      title: 'Schema',
      milestone: 1,
      goals: [1],
      questions: [question.number],
    });
    await workItemService.addWorkItem(task.id, {title: 'Service'});

    expect(task).toMatchObject({key: 'TUK-1', status: 'planning'});
    expect(board?.workflow).toMatchObject({name: 'Simple', taskId: task.id});
    expect(board?.columns.map(c => c.name)).toEqual(['Todo', 'Doing', 'Done']);
    expect(column('Todo')).not.toBe(todo.id);
    expect(schema).toMatchObject({number: 1, columnId: column('Todo')});
    expect(await statusOf(task.id)).toBe('planning');

    // A question it depends on doesn't hold it back.
    await boardService.moveWorkItem(task.id, 1, way('Start'));
    expect(await statusOf(task.id)).toBe('in_progress');

    await boardService.moveWorkItem(task.id, 1, way('Finish'));
    await boardService.moveWorkItem(task.id, 2, way('Start'));
    await boardService.moveWorkItem(task.id, 2, way('Finish'));
    expect(await statusOf(task.id)).toBe('done');

    await workItemService.approveWorkItem(task.id, 1);
    expect(await statusOf(task.id)).toBe('done');
    await workItemService.approveWorkItem(task.id, 2);
    expect(await statusOf(task.id)).toBe('approved');

    await questionService.answerQuestion(task.id, 1, {options: [2, 0]});
    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('cancelled');
    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('approved');

    expect(
      (await questionService.listQuestions(task.id)).map(q => [
        q.number,
        answerText(q),
        q.chosenOptions,
      ]),
    ).toEqual([[1, 'facts, tasks', [0, 2]]]);
    expect(
      (await workItemService.listWorkItems(task.id)).map(w => [
        w.number,
        w.title,
        w.columnId,
        w.approvedAt,
      ]),
    ).toEqual([
      [1, 'Schema', column('Done'), now],
      [2, 'Service', column('Done'), now],
    ]);
    // The saved workflow is as it was.
    expect(
      (await workflowService.getWorkflow(simple.id)).columns.map(c => c.id),
    ).toEqual([todo.id, doing.id, done.id]);
  });

  it('has no board, and its work items no column, while no workflow is saved', async () => {
    const {taskService, workItemService, workflowService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });

    const item = await workItemService.addWorkItem(task.id, {title: 'Schema'});

    expect(item.columnId).toBeNull();
    expect(await workflowService.getBoard(task.id)).toBeNull();
    expect(await workflowService.listWorkflows()).toEqual([]);
    expect(await statusOf(task.id)).toBe('planning');
  });

  it('numbers tasks per project, and finds one by its key', async () => {
    const {taskService} = services;
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: '/work/other',
      baseBranch: 'dev',
    });

    const first = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'First',
    });
    const second = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Second',
    });
    const theirs = await taskService.createTask(other.id, {
      type: 'feat',
      title: 'Theirs',
    });

    expect([first.key, second.key, theirs.key]).toEqual([
      'TUK-1',
      'TUK-2',
      'OTH-1',
    ]);
    expect((await taskService.getTaskByKey(projectId, 'TUK-2'))?.id).toBe(
      second.id,
    );
    expect(await taskService.getTaskByKey(projectId, 'OTH-1')).toBeNull();
  });

  it("only links a work item to its own task's plan and its project's tags", async () => {
    const {taskService, goalService, workItemService, tagService} = services;
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: '/work/other',
      baseBranch: 'dev',
    });
    const mine = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Mine',
    });
    const theirs = await taskService.createTask(other.id, {
      type: 'feat',
      title: 'Theirs',
    });
    await goalService.addGoal(theirs.id, 'Their goal');
    const theirTag = await tagService.addTag(other.id, 'db');
    const myTag = await tagService.addTag(projectId, 'db');

    await expect(
      workItemService.addWorkItem(mine.id, {title: 'x', goals: [1]}),
    ).rejects.toThrow('The task has no goal G1.');
    await expect(
      workItemService.addWorkItem(mine.id, {title: 'x', tagIds: [theirTag.id]}),
    ).rejects.toStrictEqual(new TagNotFoundError(theirTag.id));

    const item = await workItemService.addWorkItem(mine.id, {
      title: 'x',
      tagIds: [myTag.id],
    });
    expect(item.tagIds).toEqual([myTag.id]);
    await tagService.removeTag(myTag.id);
    expect((await workItemService.listWorkItems(mine.id))[0]?.tagIds).toEqual(
      [],
    );
  });

  it("lists a project's tasks oldest first, and removes one with all of its plan", async () => {
    const {taskService, questionService, workItemService} = services;
    const first = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'First',
    });
    vi.setSystemTime(new Date(now.getTime() + 1000));
    const second = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Second',
    });
    await questionService.askQuestion(first.id, {text: 'Why?'});
    await workItemService.addWorkItem(first.id, {title: 'Do it'});

    expect(
      (await taskService.listTasks(projectId)).map(t => [t.title, t.status]),
    ).toEqual([
      ['First', 'planning'],
      ['Second', 'planning'],
    ]);

    await taskService.removeTask(first.id);

    expect((await taskService.listTasks(projectId)).map(t => t.id)).toEqual([
      second.id,
    ]);
    expect(await questionService.listQuestions(first.id)).toEqual([]);
    expect(await workItemService.listWorkItems(first.id)).toEqual([]);
    await expect(taskService.removeTask(first.id)).rejects.toStrictEqual(
      new TaskNotFoundError(first.id),
    );
  });

  it('is refused for a project that does not exist', async () => {
    await expect(
      services.taskService.createTask('nope', {type: 'feat', title: 'x'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
  });
});
