import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {basename, dirname, join} from 'node:path';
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

/** What the session's agent was told, in order. */
async function prompts(sessionId: string) {
  return (await db.sessionEvents.listEventsBySession(sessionId))
    .filter(e => e.type === 'prompt')
    .map(e => (e.data as {text: string}).text);
}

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
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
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

/**
 * A saved workflow of To do, Doing and Done, with the named agents given
 * and nothing in its graph but Start and End, and what `more` adds.
 */
async function workflowWith(
  name: string,
  agents: Array<{name: string; scope?: 'item' | 'task'}>,
  more: (parts: {
    nodes: Record<string, string>;
    agents: Record<string, string>;
    columns: Record<string, string>;
    workflowId: string;
  }) => Promise<void> = async () => {},
) {
  const {workflowService} = services;
  const saved = await workflowService.createWorkflow(name);
  const columns = {
    todo: (
      await workflowService.addColumn(saved.id, {
        name: 'To do',
        category: 'unstarted',
      })
    ).id,
    doing: (await workflowService.addColumn(saved.id, {name: 'Doing'})).id,
    done: (
      await workflowService.addColumn(saved.id, {
        name: 'Done',
        category: 'done',
      })
    ).id,
  };
  const named: Record<string, string> = {};
  for (const a of agents) {
    named[a.name] = (await workflowService.addAgent(saved.id, a)).id;
  }
  const {nodes} = await workflowService.getWorkflow(saved.id);
  await more({
    nodes: {
      start: nodes.find(n => n.type === 'start')?.id as string,
      end: nodes.find(n => n.type === 'end')?.id as string,
    },
    agents: named,
    columns,
    workflowId: saved.id,
  });
  return saved;
}

describe('a task', () => {
  it('is planned with questions, milestones, goals and work items, and its status follows the columns its work items are in', async () => {
    const {
      taskService,
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      boardService,
    } = services;
    const simple = await workflowWith('Simple', []);
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: ' Sessions ',
      goal: ' Talk to the agent ',
      scope: 'No UI',
    });
    const board = await workflowService.getBoard(task.id);
    const column = (name: string) =>
      board?.columns.find(c => c.name === name)?.id;
    await questionService.askQuestion(task.id, {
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
    expect(board?.workflow).toMatchObject({name: 'Simple', taskId: task.id});
    expect(board?.columns.map(c => c.name)).toEqual(['To do', 'Doing', 'Done']);
    expect(column('To do')).not.toBe(
      (await workflowService.getWorkflow(simple.id)).columns[0]?.id,
    );
    expect(schema).toMatchObject({number: 1, columnId: column('To do')});
    expect(await statusOf(task.id)).toBe('planning');

    // An open question doesn't hold it back.
    await boardService.moveWorkItem(task.id, 1, 'Doing');
    expect(await statusOf(task.id)).toBe('in_progress');
    await boardService.moveWorkItem(task.id, 1, 'Done');
    expect(await statusOf(task.id)).toBe('in_progress');
    await boardService.moveWorkItem(task.id, 2, 'done');
    expect(await statusOf(task.id)).toBe('done');

    await questionService.answerQuestion(task.id, 1, {options: [2, 0]});
    await taskService.cancelTask(task.id);
    expect(await statusOf(task.id)).toBe('cancelled');
    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('done');
    expect((await taskService.approveTask(task.id)).approved).toBe(true);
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
      ]),
    ).toEqual([
      [1, 'Schema', column('Done')],
      [2, 'Service', column('Done')],
    ]);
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

  it("stops its agents' turns when it is cancelled, and comes back when it is restored", async () => {
    const {taskService, workItemService, boardService, sessionService} =
      services;
    const slow = await workflowWith(
      'Slow',
      [{name: 'Build'}],
      async ({nodes, agents, workflowId}) => {
        const send = await services.workflowService.addNode(workflowId, {
          type: 'send',
          x: 0,
          y: 0,
          config: {agentId: agents.Build, text: 'wait'},
        });
        await services.workflowService.addWire(workflowId, {
          fromNodeId: nodes.start as string,
          fromPort: 'out',
          toNodeId: send.id,
        });
      },
    );
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
      workflowId: slow.id,
    });
    const item = await workItemService.addWorkItem(task.id, {title: 'Schema'});
    await boardService.startWorkItems(task.id, [1]);
    let build = '';
    await vi.waitFor(async () => {
      const [session] = (
        await sessionService.listWorkItemSessions(item.id)
      ).filter(s => s.agentId !== null);
      expect(session?.status).toBe('working');
      build = session?.id as string;
      // The agent has the prompt.
      expect(await prompts(build)).toEqual(['wait']);
    });

    await taskService.cancelTask(task.id);

    expect(await statusOf(task.id)).toBe('cancelled');
    await vi.waitFor(async () =>
      expect(
        (await db.sessionEvents.listEventsBySession(build)).map(e => e.type),
      ).toEqual(['prompt', 'cancel', 'message', 'stop']),
    );
    expect((await sessionService.getSession(build)).status).toBe('idle');
    await taskService.restoreTask(task.id);
    expect(await statusOf(task.id)).toBe('planning');
  });
});

describe("a task's combined folder", () => {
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

    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1', 'combined');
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
    expect(git(repo.repo, 'rev-parse', 'refs/tukod/TUK-1/combined/base')).toBe(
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
    expect(other.worktreePath).toBe(
      join(repo.worktreeRoot, 'TUK', 'TUK-2', 'combined'),
    );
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
    const path = join(repo.worktreeRoot, 'TUK', 'TUK-1', 'combined');
    write(path, 'stray.txt', 'in the way');

    await expect(
      taskService.createTask(projectId, {type: 'feat', title: 'x'}),
    ).rejects.toThrow(/already exists/);
    expect(await taskService.listTasks(projectId)).toEqual([]);
  });
});

describe('approving a task', () => {
  /**
   * A task on a workflow whose End tells Closer, an agent for the whole
   * task, to wrap it up; with W1 and W2.
   */
  async function wrappedUp() {
    const wrap = await workflowWith(
      'Wrap',
      [{name: 'Closer', scope: 'task'}],
      async ({nodes, agents, workflowId}) => {
        const send = await services.workflowService.addNode(workflowId, {
          type: 'send',
          x: 0,
          y: 0,
          config: {agentId: agents.Closer, text: 'Wrap up {task.key}'},
        });
        await services.workflowService.addWire(workflowId, {
          fromNodeId: nodes.end as string,
          fromPort: 'out',
          toNodeId: send.id,
        });
      },
    );
    const task = await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
      workflowId: wrap.id,
    });
    const w1 = await services.workItemService.addWorkItem(task.id, {
      title: 'Schema',
    });
    const w2 = await services.workItemService.addWorkItem(task.id, {
      title: 'Service',
    });
    const closer = (await services.workflowService.getBoard(task.id))?.agents[0]
      ?.id as string;
    return {task, w1, w2, combined: task.worktreePath as string, closer};
  }

  /** What the named agent's session for the whole task was told. */
  async function toldOf(agentId: string): Promise<string[]> {
    const session = await services.sessionService.findAgentSession(
      agentId,
      null,
    );
    return session === null ? [] : prompts(session.id);
  }

  it("runs its End chains, waits for its agents, and then holds back while something would be lost, saying what: changes the project's folder doesn't have, commits no branch has, and changes a work item never sent", async () => {
    const {taskService, worktreeService} = services;
    write(repo.repo, 'notes.txt', 'notes\n');
    git(repo.repo, 'add', '--all');
    git(repo.repo, 'commit', '--quiet', '-m', 'notes');
    const {task, w1, w2, combined, closer} = await wrappedUp();
    // A branch made in the combined folder, and let go of.
    git(combined, 'switch', '--quiet', '--create', 'feat/0001-sessions');
    write(combined, 'feature.txt', 'on a branch\n');
    git(combined, 'add', '--all');
    git(combined, 'commit', '--quiet', '-m', 'feat: add the feature');
    git(combined, 'switch', '--quiet', '--detach');
    // A commit on no branch.
    write(combined, 'built.txt', 'on no branch\n');
    git(combined, 'add', 'built.txt');
    git(combined, 'commit', '--quiet', '-m', 'build');
    // Changes the project's folder doesn't have, and one it has.
    write(combined, 'README.md', '# app\nmore\n');
    rmSync(join(combined, 'notes.txt'));
    write(combined, 'same.txt', 'in both\n');
    write(repo.repo, 'same.txt', 'in both\n');
    // W2 sent its change; W1 never did.
    write(w2.worktreePath as string, 'w2.txt', 'sent\n');
    await worktreeService.sendToCombined(w2.id);
    write(w1.worktreePath as string, 'w1.txt', 'never sent\n');

    const held = await taskService.approveTask(task.id);

    expect(held.approved).toBe(false);
    expect([...held.leftovers.uncommitted].sort()).toEqual([
      'README.md',
      'notes.txt (deleted)',
      'w2.txt',
    ]);
    expect(held.leftovers.commitsOnNoBranch).toBe(1);
    expect(held.leftovers.unsent).toEqual([{number: 1, files: ['w1.txt']}]);
    expect(await statusOf(task.id)).toBe('planning');
    expect(existsSync(combined)).toBe(true);
    // End ran, and its agent was done before anything was looked at, in the
    // combined folder.
    expect(await toldOf(closer)).toEqual(['Wrap up TUK-1']);
    const session = await services.sessionService.findAgentSession(
      closer,
      null,
    );
    expect(
      (await db.sessionEvents.listEventsBySession(session?.id as string)).map(
        e => e.type,
      ),
    ).toEqual(['prompt', 'message', 'stop']);
    expect(agent.started[0]?.options.cwd).toBe(combined);

    const approved = await taskService.approveTask(task.id, {anyway: true});

    expect(approved).toEqual({
      approved: true,
      leftovers: {uncommitted: [], commitsOnNoBranch: 0, unsent: []},
    });
    expect(await statusOf(task.id)).toBe('approved');
    expect(existsSync(combined)).toBe(false);
    expect(existsSync(w1.worktreePath as string)).toBe(false);
    expect(existsSync(w2.worktreePath as string)).toBe(false);
    expect(worktrees()).toEqual(['app']);
    expect((await taskService.getTask(task.id))?.worktreePath).toBeNull();
    expect(
      (await services.workItemService.listWorkItems(task.id)).map(
        i => i.worktreePath,
      ),
    ).toEqual([null, null]);
    // Its refs stay, so its diffs still show; its branches stay.
    expect(refsUnder('refs/tukod/TUK-1/W1/')).toContain('base');
    expect(refsUnder('refs/tukod/TUK-1/W2/')).toEqual(
      expect.arrayContaining(['base', 'sent']),
    );
    expect(refsUnder('refs/tukod/TUK-1/combined/')).toContain('base');
    const diff = await worktreeService.itemDiff(w1.id);
    expect(diff.live).toBe(false);
    expect(diff.patch).toContain('+never sent');
    expect(git(repo.repo, 'show', 'feat/0001-sessions:feature.txt')).toBe(
      'on a branch',
    );
    // End ran once.
    expect(await toldOf(closer)).toEqual(['Wrap up TUK-1']);
    // Approving it again changes nothing.
    expect(await taskService.approveTask(task.id)).toEqual(approved);
  });

  it('approves at once when nothing would be lost', async () => {
    const {taskService} = services;
    const {task, combined, closer} = await wrappedUp();

    expect(await taskService.approveTask(task.id)).toEqual({
      approved: true,
      leftovers: {uncommitted: [], commitsOnNoBranch: 0, unsent: []},
    });

    expect(await toldOf(closer)).toEqual(['Wrap up TUK-1']);
    expect(existsSync(combined)).toBe(false);
    expect(worktrees()).toEqual(['app']);
    expect(await statusOf(task.id)).toBe('approved');
  });

  it('runs its End chains before its folders go even when it is approved anyway at once', async () => {
    const {taskService} = services;
    const {task, w1, combined, closer} = await wrappedUp();
    write(w1.worktreePath as string, 'w1.txt', 'never sent\n');

    expect(
      (await taskService.approveTask(task.id, {anyway: true})).approved,
    ).toBe(true);

    expect(existsSync(combined)).toBe(false);
    expect(await toldOf(closer)).toEqual(['Wrap up TUK-1']);
  });
});

describe('removing a task', () => {
  it('deletes its folders and its refs, changes and all, and keeps its branches', async () => {
    const {taskService, workItemService, worktreeService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const combined = task.worktreePath as string;
    const w1 = await workItemService.addWorkItem(task.id, {title: 'Schema'});
    write(w1.worktreePath as string, 'w1.txt', 'sent\n');
    await worktreeService.sendToCombined(w1.id);
    git(combined, 'switch', '--quiet', '--create', 'feat/x');
    git(combined, 'switch', '--quiet', '--detach');
    write(combined, 'left.txt', 'never committed\n');

    await taskService.removeTask(task.id);

    expect(existsSync(combined)).toBe(false);
    expect(existsSync(w1.worktreePath as string)).toBe(false);
    expect(worktrees()).toEqual(['app']);
    expect(refsUnder('refs/tukod/')).toEqual([]);
    expect(git(repo.repo, 'branch', '--list', 'feat/x')).toContain('feat/x');
    expect(await taskService.getTask(task.id)).toBeNull();
    expect(await workItemService.listWorkItems(task.id)).toEqual([]);
  });

  it('works even when its folders were deleted by hand', async () => {
    const {taskService, workItemService} = services;
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const w1 = await workItemService.addWorkItem(task.id, {title: 'Schema'});
    // Gone from under git.
    rmSync(w1.worktreePath as string, {recursive: true, force: true});
    rmSync(task.worktreePath as string, {recursive: true, force: true});

    await taskService.removeTask(task.id);

    expect(await taskService.listTasks(projectId)).toEqual([]);
    git(repo.repo, 'worktree', 'prune');
    expect(worktrees()).toEqual(['app']);
    expect(refsUnder('refs/tukod/')).toEqual([]);
  });
});
