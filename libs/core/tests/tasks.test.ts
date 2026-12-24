import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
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
  LabelNotFoundError,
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
      overview: ' Talk to the agent ',
      scope: [
        {scope: 'api', module: 'auth/', changes: 'Sessions', impact: 'low'},
      ],
      leftOut: 'No UI',
    });
    await questionService.askQuestion(task.id, {
      text: 'Which tables?',
      options: [{label: 'facts'}, {label: 'labels'}, {label: 'tasks'}],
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
      overview: 'Talk to the agent',
      scope: [
        {
          number: 1,
          scope: 'api',
          module: 'auth/',
          changes: 'Sessions',
          impact: 'low',
          notes: '',
        },
      ],
      leftOut: 'No UI',
      type: 'feat',
      status: 'planning',
      archivedAt: null,
      cleaning: null,
      cancelledAt: null,
    });
    expect(await columnOf(task.id)).toBe('To do');

    await boardService.moveTask(task.id, 'Doing');
    expect(await statusOf(task.id)).toBe('in_progress');
    await boardService.moveTask(task.id, 'Done');
    expect(await statusOf(task.id)).toBe('done');

    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('cancelled');
    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('planning');
    expect(await columnOf(task.id)).toBe('To do');

    await questionService.answerQuestion(task.id, 1, {options: [2, 0]});
    await boardService.moveTask(task.id, 'Done');
    expect(await statusOf(task.id)).toBe('done');
    await taskService.archiveTask(task.id);
    expect(await statusOf(task.id)).toBe('archived');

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

  it("only links a work item to its own task's plan and its project's labels", async () => {
    const {taskService, goalService, workItemService, labelService} = services;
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
    const theirLabel = await labelService.addLabel(other.id, 'db');
    const myLabel = await labelService.addLabel(projectId, 'db');

    await expect(
      workItemService.addWorkItem(mine.id, {title: 'x', goals: [1]}),
    ).rejects.toThrow('The task has no goal G1.');
    await expect(
      workItemService.addWorkItem(mine.id, {
        title: 'x',
        labelIds: [theirLabel.id],
      }),
    ).rejects.toStrictEqual(new LabelNotFoundError(theirLabel.id));

    const item = await workItemService.addWorkItem(mine.id, {
      title: 'x',
      labelIds: [myLabel.id],
    });
    expect(item.labelIds).toEqual([myLabel.id]);
    await labelService.removeLabel(myLabel.id);
    expect((await workItemService.listWorkItems(mine.id))[0]?.labelIds).toEqual(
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

    await taskService.deleteTask(first.id);

    expect((await taskService.listTasks(projectId)).map(t => t.id)).toEqual([
      second.id,
    ]);
    expect(await questionService.listQuestions(first.id)).toEqual([]);
    expect(await workItemService.listWorkItems(first.id)).toEqual([]);
    await expect(taskService.deleteTask(first.id)).rejects.toStrictEqual(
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

describe('archiving a task', () => {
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

  it('says what would be lost first, then takes its folder, keeping its diff and its branches', async () => {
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
    const lone = git(folder, 'rev-parse', 'HEAD');
    // Changes the project's folder doesn't have, and one it has.
    await doItem(task.id, 1, () => write(folder, 'README.md', '# app\nmore\n'));
    rmSync(join(folder, 'notes.txt'));
    write(folder, 'same.txt', 'in both\n');
    write(repo.repo, 'same.txt', 'in both\n');

    const lost = await boardService.wouldLose(task.id);
    expect({...lost, uncommitted: [...lost.uncommitted].sort()}).toEqual({
      uncommitted: ['README.md', 'notes.txt (deleted)'],
      commitsOnNoBranch: [lone],
      working: [],
    });

    await taskService.archiveTask(task.id);

    expect(await statusOf(task.id)).toBe('archived');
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
    expect(await boardService.wouldLose(task.id)).toEqual({
      uncommitted: [],
      commitsOnNoBranch: [],
      working: [],
    });
    // It's over: archiving or cancelling it again changes nothing, but it
    // can be deleted.
    await taskService.archiveTask(task.id);
    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('archived');
    await taskService.deleteTask(task.id);
    expect(await taskService.getTask(task.id)).toBeNull();
    expect(refsUnder('refs/tukod/')).toEqual([]);
  });

  it('leaves what its links lead to alone', async () => {
    const {task, folder} = await planned();
    write(repo.repo, 'node_modules/x/index.js', 'kept\n');
    symlinkSync(
      join(repo.repo, 'node_modules'),
      join(folder, 'node_modules'),
      'junction',
    );

    await services.taskService.archiveTask(task.id);

    expect(existsSync(folder)).toBe(false);
    expect(existsSync(join(repo.repo, 'node_modules/x/index.js'))).toBe(true);
  });

  it('goes on where it was when tukod starts again, from an emptied folder too, keeping its diff', async () => {
    const {taskService, worktreeService, graphRunner} = services;
    const {task, folder} = await planned();
    await doItem(task.id, 1, () => write(folder, 'w1.txt', 'done\n'));
    // As if tukod was closed with its folder half gone.
    git(repo.repo, 'worktree', 'remove', '--force', folder);
    mkdirSync(folder);
    await db.tasks.updateTask(task.id, {
      cleaning: {kind: 'archive', error: null},
    });
    expect(await services.boardService.moveChecks(task.id)).toMatchObject(
      Object.fromEntries(
        (await services.workflowService.columnsOf(projectId))
          .slice(1)
          .map(({id}) => [id, "It's being archived."]),
      ),
    );

    await graphRunner.recover();
    await graphRunner.settle();

    expect(await taskService.getTask(task.id)).toMatchObject({
      status: 'archived',
      cleaning: null,
      worktreePath: null,
    });
    expect(existsSync(folder)).toBe(false);
    expect((await worktreeService.taskDiff(task.id)).patch).toContain('+done');
  });

  it('opens one whose folder was emptied, which can be told things and archived', async () => {
    const {graphRunner, boardService, taskService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const folder = task.worktreePath as string;
    git(repo.repo, 'worktree', 'remove', '--force', folder);
    mkdirSync(folder);

    await graphRunner.recover();
    expect(await boardService.wouldLose(task.id)).toEqual({
      uncommitted: [],
      commitsOnNoBranch: [],
      working: [],
    });
    await boardService.commentOnTask(task.id, 'Still there?');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1), {
      timeout: 5_000,
    });
    await taskService.archiveTask(task.id);

    expect(await statusOf(task.id)).toBe('archived');
    expect(existsSync(folder)).toBe(false);
  });
});

describe('deleting a task', () => {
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

    await taskService.deleteTask(task.id);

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

    await taskService.deleteTask(task.id);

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

    await taskService.deleteTask(task.id);

    expect(await taskService.listTasks(projectId)).toEqual([]);
    git(repo.repo, 'worktree', 'prune');
    expect(worktrees()).toEqual(['app']);
    expect(refsUnder('refs/tukod/')).toEqual([]);
  });
});
