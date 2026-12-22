import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {basename, dirname, join} from 'node:path';
import type {AgentTool} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  answerText,
  NoBaseBranchError,
  ProjectNotFoundError,
  TagNotFoundError,
  TaskNotFoundError,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let repo: TestRepo;
const others: TestRepo[] = [];

/** Another project, on a repo of its own, with no workflow. */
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

/** Writes a file, making its folders. */
function write(folder: string, path: string, text: string) {
  const file = join(folder, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, text);
}

const read = (folder: string, path: string) =>
  readFileSync(join(folder, path), 'utf8');

/** The project's hidden refs under the prefix, without it. */
const refsUnder = (prefix: string) =>
  git(repo.repo, 'for-each-ref', '--format=%(refname)', prefix)
    .split('\n')
    .filter(ref => ref !== '')
    .map(ref => ref.slice(prefix.length));

/** The folders of the repo's worktrees, by their last name, the repo's own first. */
const worktrees = () =>
  git(repo.repo, 'worktree', 'list', '--porcelain')
    .split('\n')
    .filter(line => line.startsWith('worktree '))
    .map(line => basename(line.slice('worktree '.length)));

/** Waits until no agent is on a turn or has one queued, for a while. */
async function quiet() {
  let calm = 0;
  await vi.waitFor(
    () => {
      const busy = services.agentHost
        .liveSessions()
        .some(l => l.status.status !== 'idle' || l.status.queued.length > 0);
      calm = busy ? 0 : calm + 1;
      if (calm < 4) throw new Error('An agent is still at work.');
    },
    {timeout: 10_000, interval: 50},
  );
}

beforeEach(async () => {
  repo = makeRepo('tukod-tasks-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
  await services.workflowService.seedWorkflows();
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
    workflowId: (await services.workflowService.workflowForNewProject())?.id,
  }));
});

afterEach(async () => {
  await quiet();
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
  for (const theirs of others.splice(0)) theirs.remove();
});

/** The status of the task, as the app shows it. */
const statusOf = async (taskId: string) =>
  (await services.taskService.getTask(taskId))?.status;

/** Puts the project on a workflow of To do, Doing and Done, where nothing happens on its own. */
async function quietBoard() {
  const {workflowService, boardService} = services;
  const {id} = await workflowService.createWorkflow('Quiet');
  const doing = await workflowService.addColumn(id, {name: 'Doing'});
  await workflowService.moveColumn(doing.id, 2);
  await boardService.useWorkflow(projectId, id);
}

/** The name of the column the task is in. `null` for none. */
async function columnOf(taskId: string) {
  const task = await services.taskService.getTask(taskId);
  const columns = await services.workflowService.columnsOf(projectId);
  return columns.find(c => c.id === task?.columnId)?.name ?? null;
}

/** Does the work item as its agent would: starts, changes the folder, stops. */
async function doItem(taskId: string, number: number, work: () => void) {
  const item = await services.workItemService.getWorkItem(taskId, number);
  await services.worktreeService.itemStarted(item);
  work();
  await services.worktreeService.itemStopped(item);
}

describe('a task', () => {
  it('is planned with questions, milestones, goals and work items, and its status follows the column it is in', async () => {
    const {
      taskService,
      questionService,
      milestoneService,
      goalService,
      workItemService,
      boardService,
    } = services;
    await quietBoard();
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: ' Sessions ',
      goal: ' Talk to the agent ',
      scope: 'No UI',
    });
    await questionService.askQuestion(task.id, {
      text: 'Which tables?',
      options: [{label: 'facts'}, {label: 'tags'}, {label: 'tasks'}],
      multiple: true,
    });
    const milestone = await milestoneService.addMilestone(task.id, 'Backend');
    const goal = await goalService.addGoal(task.id, 'Talk to the agent');
    await workItemService.addWorkItem(task.id, {
      title: 'Schema',
      milestone: 1,
      goals: [1],
    });
    await workItemService.addWorkItem(task.id, {title: 'Service'});

    expect(task).toMatchObject({
      key: 'TUK-1',
      title: 'Sessions',
      goal: 'Talk to the agent',
      scope: 'No UI',
      type: 'feat',
      status: 'planning',
      approvedAt: null,
      cancelledAt: null,
    });
    expect(await columnOf(task.id)).toBe('To do');

    await boardService.moveTask(task.id, 'Doing');
    expect(await statusOf(task.id)).toBe('in_progress');
    // It isn't approved while a question of it waits.
    await boardService.moveTask(task.id, 'Done');
    expect(await statusOf(task.id)).toBe('done');

    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('cancelled');
    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('planning');
    expect(await columnOf(task.id)).toBe('To do');

    await questionService.answerQuestion(task.id, 1, {options: [2, 0]});
    await boardService.moveTask(task.id, 'Done');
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
        w.status,
        w.milestoneId,
        w.goalIds,
      ]),
    ).toEqual([
      [1, 'Schema', 'todo', milestone.id, [goal.id]],
      [2, 'Service', 'todo', null, []],
    ]);
  });

  it('is in no column, in planning, while its project has no workflow', async () => {
    const {taskService, workflowService} = services;
    const other = await otherProject();

    const task = await taskService.createTask(other.id, {
      type: 'feat',
      title: 'Sessions',
    });

    expect(await workflowService.boardOf(other.id)).toBeNull();
    expect(task).toMatchObject({columnId: null, status: 'planning'});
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
    expect(await taskService.getTaskByKey(projectId, 'TUK-9')).toBeNull();
    expect(await taskService.getTaskByKey(projectId, 'tuk-1')).toBeNull();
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
    const second = await taskService.createTask(projectId, {
      type: 'fix',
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

  it('stops its agent when it is cancelled, keeping its folder, and comes back in To do when it is restored', async () => {
    const {taskService, workItemService, boardService, sessionService} =
      services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const folder = task.worktreePath as string;
    await workItemService.addWorkItem(task.id, {title: 'Schema'});
    const itemStatus = async () =>
      (await workItemService.getWorkItem(task.id, 1)).status;
    let working = false;
    agent.work = async (_text, {cwd, tools = []}) => {
      const start = tools.find(t => t.name === 'start_work_item') as AgentTool;
      await start.run({number: 1});
      write(cwd, 'half.txt', 'half done\n');
      working = true;
      await new Promise(() => {});
    };
    await boardService.moveTask(task.id, 'In progress');
    await vi.waitFor(() => expect(working).toBe(true), {timeout: 10_000});
    expect(await itemStatus()).toBe('active');

    await taskService.cancelTask(task.id);

    expect(await statusOf(task.id)).toBe('cancelled');
    expect(await itemStatus()).toBe('todo');
    const sessions = await sessionService.listTaskSessions(task.id);
    const build = sessions.filter(s => s.agentId !== null);
    expect(build.map(s => s.status)).toEqual(['idle']);
    const events = await sessionService.listEvents(build[0]?.id as string);
    expect(events.map(e => e.type)).toContain('cancel');
    expect(read(folder, 'half.txt')).toBe('half done\n');

    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('planning');
    expect(await columnOf(task.id)).toBe('To do');
  });
});

describe("a task's folder", () => {
  it("is made with the task: a copy of the repo at the tip of the branch it starts from, on no branch, with the project folder's git-ignored .env files copied in", async () => {
    const {taskService} = services;
    write(
      repo.repo,
      '.gitignore',
      '.env\n.env.*\n!.env.example\nnode_modules/\n',
    );
    write(repo.repo, '.env.example', 'KEY=\n');
    write(repo.repo, 'api/index.ts', 'export {};\n');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'env');
    write(repo.repo, '.env', 'KEY=1\n');
    write(repo.repo, '.env.local', 'LOCAL=1\n');
    write(repo.repo, 'api/.env', 'API=1\n');
    write(repo.repo, 'node_modules/pkg/.env', 'NOT=1\n');
    git(repo.repo, 'switch', '--quiet', '--create', 'elsewhere');
    write(repo.repo, 'later.txt', 'not on dev\n');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'later');

    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });

    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    expect(task.worktreePath).toBe(path);
    expect((await taskService.getTask(task.id))?.worktreePath).toBe(path);
    expect(read(path, 'README.md')).toBe('# app\n');
    expect(read(path, '.env.example')).toBe('KEY=\n');
    expect(existsSync(join(path, 'later.txt'))).toBe(false);
    expect(read(path, '.env')).toBe('KEY=1\n');
    expect(read(path, '.env.local')).toBe('LOCAL=1\n');
    expect(read(path, 'api/.env')).toBe('API=1\n');
    expect(existsSync(join(path, 'node_modules'))).toBe(false);
    expect(git(path, 'branch', '--show-current')).toBe('');
    expect(git(path, 'rev-parse', 'HEAD')).toBe(
      git(repo.repo, 'rev-parse', 'dev'),
    );
    expect(git(path, 'status', '--porcelain')).toBe('');
    expect(git(repo.repo, 'rev-parse', 'refs/tukod/TUK-1/base')).toBe(
      git(repo.repo, 'rev-parse', 'dev'),
    );
    // The project's own folder stays where it was.
    expect(git(repo.repo, 'branch', '--show-current')).toBe('elsewhere');

    // Another starts from the branch it is given.
    const other = await taskService.createTask(projectId, {
      type: 'fix',
      title: 'Later',
      from: 'elsewhere',
    });
    expect(read(other.worktreePath as string, 'later.txt')).toBe(
      'not on dev\n',
    );
    expect(other.worktreePath).toBe(join(repo.worktreeRoot, 'TUK', 'TUK-2'));
  });

  it("can't be made from a branch that isn't there, so neither is the task", async () => {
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
    await expect(
      services.taskService.createTask(projectId, {
        type: 'feat',
        title: 'x',
        from: 'nope',
      }),
    ).rejects.toStrictEqual(new NoBaseBranchError('nope'));
    expect(await services.taskService.listTasks(fresh.id)).toEqual([]);
    expect(await services.taskService.listTasks(projectId)).toEqual([]);
  });

  it("isn't kept, nor its task, when git won't make it", async () => {
    const {taskService} = services;
    // Something is in the way, where the folder would go.
    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    write(path, 'stray.txt', 'in the way');

    await expect(
      taskService.createTask(projectId, {type: 'feat', title: 'x'}),
    ).rejects.toThrow(/already exists/);
    expect(await taskService.listTasks(projectId)).toEqual([]);
  });
});

describe('approving a task', () => {
  /** A task with W1, on a board where nothing happens on its own. */
  async function planned() {
    await quietBoard();
    const task = await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    await services.workItemService.addWorkItem(task.id, {title: 'Schema'});
    return {task, folder: task.worktreePath as string};
  }

  /** What the task's card says waits on the person. */
  const attentionOn = async (taskId: string) =>
    (await services.boardService.getTask(taskId)).attention;

  it("holds back in Done while something would be lost, saying what: changes the project's folder doesn't have, and commits no branch has", async () => {
    const {taskService, boardService, worktreeService} = services;
    write(repo.repo, 'notes.txt', 'notes\n');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'notes');
    const {task, folder} = await planned();
    // A branch made in the folder, and let go of.
    git(folder, 'switch', '--quiet', '--create', 'feat/0001-sessions');
    write(folder, 'feature.txt', 'on a branch\n');
    git(folder, 'add', '--all');
    git(folder, 'commit', '--quiet', '-m', 'feat: add the feature');
    git(folder, 'switch', '--quiet', '--detach');
    // A commit on no branch.
    write(folder, 'built.txt', 'on no branch\n');
    git(folder, 'add', 'built.txt');
    git(folder, 'commit', '--quiet', '-m', 'build');
    // Changes the project's folder doesn't have, and one it has.
    await doItem(task.id, 1, () => write(folder, 'README.md', '# app\nmore\n'));
    rmSync(join(folder, 'notes.txt'));
    write(folder, 'same.txt', 'in both\n');
    write(repo.repo, 'same.txt', 'in both\n');

    await boardService.moveTask(task.id, 'Done');

    expect(await statusOf(task.id)).toBe('done');
    expect(await attentionOn(task.id)).toMatchObject({
      kind: 'would_lose',
      message:
        'Its folder still has 2 changed files not handed over and 1 commit on no branch.',
    });
    const held = await worktreeService.leftovers(task.id);
    expect([...held.uncommitted].sort()).toEqual([
      'README.md',
      'notes.txt (deleted)',
    ]);
    expect(held.commitsOnNoBranch).toBe(1);
    expect(existsSync(folder)).toBe(true);

    expect(await boardService.approveAnyway(task.id)).toBe(true);

    expect(await statusOf(task.id)).toBe('approved');
    expect(await attentionOn(task.id)).toBeNull();
    expect(existsSync(folder)).toBe(false);
    expect(worktrees()).toEqual(['app']);
    expect((await taskService.getTask(task.id))?.worktreePath).toBeNull();
    // Its snapshots stay, so its diff still shows; its branches stay.
    expect(refsUnder('refs/tukod/TUK-1/').sort()).toEqual([
      'base',
      'now',
      'steps',
    ]);
    const diff = await worktreeService.taskDiff(task.id);
    expect(diff.live).toBe(false);
    expect(diff.patch).toContain('+more');
    expect(diff.files.find(({path}) => path === 'README.md')?.owners).toEqual([
      1,
    ]);
    expect(git(repo.repo, 'show', 'feat/0001-sessions:feature.txt')).toBe(
      'on a branch',
    );
    // It's over: approving or cancelling it changes nothing.
    expect(await boardService.approveAnyway(task.id)).toBe(false);
    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('approved');
  });

  it('is approved at once in Done when nothing would be lost', async () => {
    const {task, folder} = await planned();

    await services.boardService.moveTask(task.id, 'Done');

    expect(await statusOf(task.id)).toBe('approved');
    expect(existsSync(folder)).toBe(false);
    expect(worktrees()).toEqual(['app']);
  });

  it('is approved in Done once the last question it waited on is answered', async () => {
    const {task} = await planned();
    await services.questionService.askQuestion(task.id, {text: 'Ship it?'});
    await services.boardService.moveTask(task.id, 'Done');
    expect(await statusOf(task.id)).toBe('done');

    await services.questionService.answerQuestion(task.id, 1, {text: 'Yes'});

    await vi.waitFor(
      async () => expect(await statusOf(task.id)).toBe('approved'),
      {timeout: 5_000},
    );
  });

  it("isn't approved anyway while it isn't in Done", async () => {
    const {task, folder} = await planned();

    expect(await services.boardService.approveAnyway(task.id)).toBe(false);

    expect(await statusOf(task.id)).toBe('planning');
    expect(existsSync(folder)).toBe(true);
  });
});

describe('removing a task', () => {
  it('deletes its folder and its snapshots, changes and all, and keeps its branches', async () => {
    const {taskService, workItemService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const folder = task.worktreePath as string;
    await workItemService.addWorkItem(task.id, {title: 'Schema'});
    await doItem(task.id, 1, () => write(folder, 'w1.txt', 'done\n'));
    git(folder, 'switch', '--quiet', '--create', 'feat/x');
    git(folder, 'switch', '--quiet', '--detach');
    write(folder, 'left.txt', 'never committed\n');

    await taskService.removeTask(task.id);

    expect(existsSync(folder)).toBe(false);
    expect(worktrees()).toEqual(['app']);
    expect(refsUnder('refs/tukod/')).toEqual([]);
    expect(git(repo.repo, 'branch', '--list', 'feat/x')).toContain('feat/x');
    expect(await taskService.getTask(task.id)).toBeNull();
    expect(await workItemService.listWorkItems(task.id)).toEqual([]);
  });

  it('stops the agent at work on it first', async () => {
    const {taskService, workItemService, boardService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    await workItemService.addWorkItem(task.id, {title: 'Schema'});
    let working = false;
    agent.work = () => {
      working = true;
      return new Promise(() => {});
    };
    await boardService.moveTask(task.id, 'In progress');
    await vi.waitFor(() => expect(working).toBe(true), {timeout: 10_000});

    await taskService.removeTask(task.id);

    expect(
      services.agentHost
        .liveSessions()
        .filter(live => live.status.status !== 'idle'),
    ).toEqual([]);
    expect(await taskService.listTasks(projectId)).toEqual([]);
    expect(existsSync(task.worktreePath as string)).toBe(false);
  });

  it('works even when its folder was deleted by hand', async () => {
    const {taskService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    // Gone from under git.
    rmSync(task.worktreePath as string, {recursive: true, force: true});

    await taskService.removeTask(task.id);

    expect(await taskService.listTasks(projectId)).toEqual([]);
    git(repo.repo, 'worktree', 'prune');
    expect(worktrees()).toEqual(['app']);
    expect(refsUnder('refs/tukod/')).toEqual([]);
  });
});
