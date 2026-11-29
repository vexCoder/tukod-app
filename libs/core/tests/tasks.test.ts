import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  answerText,
  NoBaseBranchError,
  NoWorktreeError,
  ProjectNotFoundError,
  TagNotFoundError,
  TaskNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

const now = new Date(Date.UTC(2026, 10, 28, 12, 0));

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let repo: TestRepo;
const others: TestRepo[] = [];

/** Another project, on a repo of its own. */
async function otherProject() {
  const theirs = makeRepo('tukod-other-');
  others.push(theirs);
  return db.projects.createProject({
    name: 'other',
    key: 'OTH',
    path: theirs.repo,
    baseBranch: 'dev',
  });
}

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  repo = makeRepo('tukod-tasks-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: repo.worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await db.close();
  vi.useRealTimers();
  repo.remove();
  for (const theirs of others.splice(0)) theirs.remove();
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
    const other = await otherProject();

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
    const other = await otherProject();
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

describe("a task's worktree", () => {
  it("is made with the task: a copy of the repo at the tip of its base branch, on no branch, in a folder named after the task's key", async () => {
    const {taskService} = services;
    git(repo.repo, 'checkout', '--quiet', '-b', 'elsewhere');
    writeFileSync(join(repo.repo, 'later.txt'), 'not on dev');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'later');

    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });

    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    expect(task.worktreePath).toBe(path);
    expect((await taskService.getTask(task.id))?.worktreePath).toBe(path);
    expect(readFileSync(join(path, 'README.md'), 'utf8')).toBe('# app\n');
    expect(existsSync(join(path, 'later.txt'))).toBe(false);
    expect(git(path, 'branch', '--show-current')).toBe('');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(
      git(repo.repo, 'rev-parse', 'dev'),
    );
    // The project's own folder stays where it was.
    expect(git(repo.repo, 'branch', '--show-current')).toBe('elsewhere');
  });

  it('goes when the task is merged, and the branches made in it stay with their commits', async () => {
    const {taskService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const path = task.worktreePath as string;
    git(path, 'checkout', '--quiet', '-b', 'feat/0001-sessions');
    writeFileSync(join(path, 'sessions.ts'), 'export {};\n');
    git(path, 'add', '--all');
    git(path, 'commit', '--quiet', '-m', 'feat: add sessions');
    writeFileSync(join(path, 'left.txt'), 'never committed');

    expect(await taskService.removeWorktree(task.id)).toBe(path);

    expect(existsSync(path)).toBe(false);
    expect(git(repo.repo, 'worktree', 'list')).not.toContain('TUK-1');
    expect(git(repo.repo, 'show', 'feat/0001-sessions:sessions.ts')).toBe(
      'export {};',
    );
    expect((await taskService.getTask(task.id))?.worktreePath).toBeNull();
    await expect(taskService.removeWorktree(task.id)).rejects.toStrictEqual(
      new NoWorktreeError('TUK-1'),
    );
  });

  it('goes with the task when it is removed, its branches staying', async () => {
    const {taskService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const path = task.worktreePath as string;
    git(path, 'checkout', '--quiet', '-b', 'feat/x');

    await taskService.removeTask(task.id);

    expect(existsSync(path)).toBe(false);
    expect(git(repo.repo, 'worktree', 'list')).not.toContain('TUK-1');
    expect(git(repo.repo, 'branch', '--list', 'feat/x')).toContain('feat/x');
  });

  it('is removed with its task even when its folder was deleted by hand', async () => {
    const {taskService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    // Gone from under git.
    rmSync(task.worktreePath as string, {recursive: true, force: true});

    await taskService.removeTask(task.id);

    expect(await taskService.listTasks(projectId)).toEqual([]);
    expect(git(repo.repo, 'worktree', 'list')).not.toContain('TUK-1');
  });

  it("can't be made from a base branch with no commits yet, so neither is the task", async () => {
    const empty = makeRepo('tukod-empty-');
    others.push(empty);
    execFileSync('git', [
      'init',
      '--quiet',
      '--initial-branch',
      'main',
      join(empty.dir, 'new'),
    ]);
    const fresh = await db.projects.createProject({
      name: 'fresh',
      key: 'NEW',
      path: join(empty.dir, 'new'),
      baseBranch: 'main',
    });

    await expect(
      services.taskService.createTask(fresh.id, {type: 'feat', title: 'x'}),
    ).rejects.toStrictEqual(new NoBaseBranchError('main'));
    expect(await services.taskService.listTasks(fresh.id)).toEqual([]);
  });

  it("isn't kept, nor its task, when git won't make it", async () => {
    const {taskService} = services;
    // Something is in the way, where the worktree would go.
    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    mkdirSync(path, {recursive: true});
    writeFileSync(join(path, 'stray.txt'), 'in the way');

    await expect(
      taskService.createTask(projectId, {type: 'feat', title: 'x'}),
    ).rejects.toThrow(/already exists/);
    expect(await taskService.listTasks(projectId)).toEqual([]);
  });
});
