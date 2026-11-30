import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {Shell} from '@tukod/infra-shell';
import {TRPCError} from '@trpc/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  ActionService,
  AgentHost,
  AlreadyAGitRepoError,
  BoardEvents,
  type BoardWorkItem,
  BlankCommentError,
  BlankTaskTitleError,
  BlankWorkflowNameError,
  BoardService,
  ColumnInUseError,
  FormRequiredError,
  GoalService,
  Locks,
  NoBoardError,
  NotInColumnError,
  NotManualTransitionError,
  SameColumnTransitionError,
  sessionScopes,
  TestCaseNotFoundError,
  TestCaseService,
  TransitionExistsError,
  WorkflowNotFoundError,
  WorkflowService,
  WorkItemSessionService,
  MilestoneService,
  QuestionService,
  TaskNotFoundError,
  TaskService,
  WorkItemService,
  BlankProjectNameError,
  BlankFactLabelError,
  FactService,
  InvalidFactKeyError,
  InvalidProjectKeyError,
  OneOptionOnlyError,
  ProjectKeyTakenError,
  ProjectNotFoundError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  PermissionRequestNotFoundError,
  ProjectService,
  SessionNotFoundError,
  SessionService,
  TagNameTakenError,
  TagService,
  UnknownBaseBranchError,
} from '@tukod/core';
import {AgentLoginRequiredError} from '@tukod/infra-agent';
import {FakeAgent, SAMPLE_CONTEXT} from '@tukod/infra-agent/testing';
import {appRouter} from '../src/api/routers/api.router';
import type {ApiContext, Logger} from '../src/api/trpc/trpc.context';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

let dir: string;
let db: Database;
let picked: string | null;
/** What the window was asked to do, in order. */
let windowCalls: string[];
let agent: FakeAgent;
let logs: Array<{level: 'info' | 'error'; line: string; error?: unknown}>;
let api: ReturnType<typeof appRouter.createCaller>;
/** What `api` calls through. */
let context: ApiContext;

const logger: Logger = {
  info: line => logs.push({level: 'info', line}),
  error: (line, error) => logs.push({level: 'error', line, error}),
};

/**
 * Every service the API uses, on the given database, wired the way the app's
 * container does. Tasks' worktrees go in the test's folder.
 */
function contextFor(database: Database): ApiContext {
  const repositories = {
    projectRepository: database.projects,
    counterRepository: database.counters,
    factRepository: database.facts,
    tagRepository: database.tags,
    workflowRepository: database.workflows,
    columnRepository: database.columns,
    transitionRepository: database.transitions,
    taskRepository: database.tasks,
    questionRepository: database.questions,
    milestoneRepository: database.milestones,
    goalRepository: database.goals,
    workItemRepository: database.workItems,
    testCaseRepository: database.testCases,
    sessionRepository: database.sessions,
    sessionEventRepository: database.sessionEvents,
  };
  const git = new Git();
  const locks = new Locks();
  const boardEvents = new BoardEvents();
  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  const workflowService = new WorkflowService(repositories);
  let projectService: ProjectService | null = null;
  let workItemSessionService: WorkItemSessionService | null = null;
  const sessionService = new SessionService({
    ...repositories,
    sessionScopes: sessionScopes(() => ({
      projectService: projectService as ProjectService,
      workItemSessionService: workItemSessionService as WorkItemSessionService,
    })),
    agentHost: new AgentHost({
      agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
    }),
  });
  const tasks = {
    workflowService,
    taskService: new TaskService({
      ...repositories,
      workflowService,
      sessionService,
      git,
      locks,
      worktreeRoot: join(dir, 'worktrees'),
    }),
    questionService: new QuestionService({...repositories, sessionService}),
    milestoneService: new MilestoneService(repositories),
    goalService: new GoalService(repositories),
    workItemService: new WorkItemService({
      ...repositories,
      workflowService,
      boardEvents,
    }),
    testCaseService: new TestCaseService({
      ...repositories,
      sessionService,
      boardEvents,
    }),
    tagService,
  };
  const boardService = new BoardService({
    ...repositories,
    workflowService,
    sessionService,
    locks,
    boardEvents,
    actionService: new ActionService({...repositories, shell: new Shell()}),
  });
  projectService = new ProjectService({
    ...repositories,
    ...tasks,
    git,
    factService,
    boardService,
  });
  workItemSessionService = new WorkItemSessionService({
    ...repositories,
    ...tasks,
    projectService,
    sessionService,
    boardService,
  });
  return {
    projectService,
    factService,
    ...tasks,
    boardService,
    sessionService,
    folderPicker: {pickFolder: () => Promise.resolve(picked)},
    windowControls: {
      minimize: () => void windowCalls.push('minimize'),
      toggleMaximize: () => void windowCalls.push('toggleMaximize'),
      close: () => void windowCalls.push('close'),
    },
    logger,
  };
}

/** The ids of every work item's sessions. */
async function workItemSessions(): Promise<string[]> {
  const ids: string[] = [];
  for (const project of await db.projects.listProjects()) {
    for (const task of await db.tasks.listTasksByProject(project.id)) {
      for (const item of await db.workItems.listWorkItemsByTask(task.id)) {
        const sessions = await db.sessions.listSessionsByWorkItem(item.id);
        ids.push(...sessions.map(s => s.id));
      }
    }
  }
  return ids;
}

/** A caller with its own database, for tests that break it. */
async function callerWithOwnDatabase(): Promise<{
  api: ReturnType<typeof appRouter.createCaller>;
  db: Database;
}> {
  const own = await openDatabase({kind: 'sqlite', path: ':memory:'});
  return {api: appRouter.createCaller(contextFor(own)), db: own};
}

/** The code and wrapped error a call was refused with. */
async function refusal(
  call: Promise<unknown>,
): Promise<{code: string; cause: unknown}> {
  const error = await call.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(TRPCError);
  const {code, cause} = error as TRPCError;
  return {code, cause};
}

/** Runs git in `folder` to set a repo up, the way a person would. */
function run(folder: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-C',
      folder,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      ...args,
    ],
    {stdio: 'pipe'},
  );
}

/** A repo with one commit on `main` and a `dev` branch. */
function repo(name: string): string {
  const folder = join(dir, name);
  run(dir, 'init', '--quiet', '--initial-branch', 'main', folder);
  run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  run(folder, 'branch', 'dev');
  return folder;
}

/** A project with a task in it, through the API. */
async function taskIn(folder: string) {
  const {id: projectId} = await api.projects.addProject({
    folder,
    baseBranch: 'dev',
  });
  const task = await api.tasks.createTask({
    type: 'feat',
    projectId,
    title: ' Sessions ',
    goal: 'Talk to the agent',
  });
  return {projectId, task};
}

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  dir = mkdtempSync(join(tmpdir(), 'tukod-api-'));
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  picked = null;
  windowCalls = [];
  logs = [];
  agent = new FakeAgent();
  context = contextFor(db);
  api = appRouter.createCaller(context);
});

afterEach(async () => {
  vi.useRealTimers();
  // Every agent turn the board started is over before the database goes.
  await vi.waitFor(async () => {
    for (const session of await workItemSessions()) {
      const events = await db.sessionEvents.listEventsBySession(session);
      const prompts = events.filter(e => e.type === 'prompt').length;
      const ends = events.filter(e => e.type === 'stop').length;
      if (prompts > ends) throw new Error('An agent is still working.');
    }
  });
  await db.close();
  rmSync(dir, {recursive: true, force: true});
});

describe('projects', () => {
  it('inspects a folder, adds its repo, and lists it', async () => {
    const folder = repo('linkhq');

    expect(await api.projects.inspectFolder({folder})).toEqual({
      root: folder,
      branches: ['dev', 'main'],
    });
    const project = await api.projects.addProject({folder, baseBranch: 'dev'});

    expect(project).toEqual({
      id: project.id,
      name: 'linkhq',
      key: 'LIN',
      path: folder,
      folders: [],
      baseBranch: 'dev',
      createdAt: now,
      updatedAt: now,
    });
    expect(await api.projects.listProjects()).toEqual([project]);
    expect(await api.projects.getProject({id: project.id})).toEqual(project);
  });

  it('takes the other folders its agents may work in when added or made, and changes them and the name later', async () => {
    const folder = repo('linkhq');
    const docs = join(dir, 'docs');
    const art = join(dir, 'art');

    const {id} = await api.projects.addProject({
      folder,
      baseBranch: 'dev',
      folders: [docs, folder],
    });
    const made = await api.projects.createProject({
      folder: join(dir, 'pixel'),
      baseBranch: 'dev',
      folders: [art],
    });

    expect((await api.projects.getProject({id}))?.folders).toEqual([docs]);
    expect(made.folders).toEqual([art]);
    const session = await api.sessions.getProjectSession({projectId: id});
    await api.sessions.sendMessage({sessionId: session.id, text: 'hello'});
    expect(agent.started[0]?.options.additionalDirectories).toEqual([docs]);

    await api.projects.updateProject({id, name: ' LinkHQ ', folders: [art]});
    expect(await api.projects.getProject({id})).toMatchObject({
      name: 'LinkHQ',
      folders: [art],
    });
    expect(
      await refusal(api.projects.updateProject({id: 'nope', folders: []})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new ProjectNotFoundError('nope'),
    });
    expect(
      await refusal(api.projects.updateProject({id, name: ' '})),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankProjectNameError()});
  });

  it('creates a new project as a git repo', async () => {
    const folder = join(dir, 'pixel-tool');

    const project = await api.projects.createProject({
      folder,
      baseBranch: 'dev',
      name: 'Pixel Tool',
    });

    expect(project).toMatchObject({name: 'Pixel Tool', path: folder});
    expect(existsSync(join(folder, '.git'))).toBe(true);
  });

  it("gives the service's refusals their own codes, with the error they wrap", async () => {
    const folder = repo('linkhq');
    await api.projects.addProject({folder, baseBranch: 'dev'});

    expect(
      await refusal(api.projects.addProject({folder: dir, baseBranch: 'dev'})),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new NotAGitRepoError(dir)});
    expect(
      await refusal(api.projects.addProject({folder, baseBranch: 'release'})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new UnknownBaseBranchError(folder, 'release'),
    });
    expect(
      await refusal(api.projects.addProject({folder, baseBranch: 'dev'})),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new ProjectAlreadyAddedError(folder),
    });
    expect(
      await refusal(api.projects.createProject({folder, baseBranch: 'dev'})),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new AlreadyAGitRepoError(folder),
    });
    expect(
      await refusal(
        api.projects.createProject({
          folder: join(dir, 'new'),
          baseBranch: 'dev',
          name: ' ',
        }),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankProjectNameError()});
  });

  it('leaves a real failure as INTERNAL_SERVER_ERROR', async () => {
    const own = await callerWithOwnDatabase();
    await own.db.close();

    const {code, cause} = await refusal(own.api.projects.listProjects());

    expect(code).toBe('INTERNAL_SERVER_ERROR');
    expect(cause).toBeInstanceOf(Error);
  });

  it('refuses input of the wrong shape before the service sees it', async () => {
    await expect(
      api.projects.addProject({folder: dir} as never),
    ).rejects.toMatchObject({code: 'BAD_REQUEST'});
    expect(await api.projects.listProjects()).toEqual([]);
  });
});

describe('dialogs', () => {
  it("gives back the platform's folder picker answer", async () => {
    picked = 'W:\\work\\app';
    expect(await api.dialogs.pickFolder()).toBe('W:\\work\\app');

    picked = null;
    expect(await api.dialogs.pickFolder()).toBeNull();
  });
});

describe('window', () => {
  it("hands the window bar's buttons to the window, in the order pressed", async () => {
    await api.window.minimize();
    await api.window.toggleMaximize();
    await api.window.toggleMaximize();
    await api.window.close();

    expect(windowCalls).toEqual([
      'minimize',
      'toggleMaximize',
      'toggleMaximize',
      'close',
    ]);
  });
});

describe('logging', () => {
  it('logs each call, and a refusal, as info', async () => {
    const folder = repo('linkhq');

    await api.projects.addProject({folder, baseBranch: 'dev'});
    await api.projects
      .addProject({folder: dir, baseBranch: 'dev'})
      .catch(() => null);

    expect(logs).toEqual([
      {level: 'info', line: 'mutation projects.addProject ok (0ms)'},
      {
        level: 'info',
        line: `mutation projects.addProject BAD_REQUEST NotAGitRepoError: ${dir} is not in a git repo. (0ms)`,
      },
    ]);
  });

  it('logs input of the wrong shape as info', async () => {
    await api.projects.addProject({folder: dir} as never).catch(() => null);

    expect(logs.map(log => log.level)).toEqual(['info']);
    expect(logs[0]?.line).toMatch(
      /^mutation projects\.addProject BAD_REQUEST /,
    );
  });

  it('logs a real failure as an error, with what caused it', async () => {
    const own = await callerWithOwnDatabase();
    await own.db.close();

    const {cause} = await refusal(own.api.projects.listProjects());

    const {name, message} = cause as Error;
    expect(logs).toEqual([
      {
        level: 'error',
        line: `query projects.listProjects INTERNAL_SERVER_ERROR ${name}: ${message} (0ms)`,
        error: cause,
      },
    ]);
  });
});

describe('project details', () => {
  it('keeps the facts, rules among them, and tags it is given', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });

    const dbTag = await api.projects.tags.addTag({projectId, name: 'db'});
    const folder = await api.projects.facts.setFact({
      projectId,
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tagIds: [dbTag.id],
    });
    await api.projects.facts.setFact({
      projectId,
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });
    const rule = await api.projects.facts.setFact({
      projectId,
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It costs money',
    });

    expect(await api.projects.facts.listFacts({projectId})).toEqual([
      {
        id: folder.id,
        projectId,
        key: 'folder.infra-db',
        label: 'libs/infra-db/',
        value: 'the database',
        tagIds: [dbTag.id],
        position: 1,
        createdAt: now,
        updatedAt: now,
      },
      {
        id: rule.id,
        projectId,
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It costs money',
        tagIds: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    expect(await api.projects.tags.listTags({projectId})).toEqual([dbTag]);

    await api.projects.tags.removeTag({id: dbTag.id});
    expect(
      (await api.projects.facts.listFacts({projectId})).map(f => f.tagIds),
    ).toEqual([[], []]);

    await api.projects.facts.removeFact({projectId, key: 'rule.no-xero'});
    await api.projects.facts.removeFact({projectId, key: 'folder.infra-db'});
    expect(await api.projects.facts.listFacts({projectId})).toEqual([]);
    expect(await api.projects.tags.listTags({projectId})).toEqual([]);
  });

  it('gives their refusals their own codes', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    await api.projects.tags.addTag({projectId, name: 'db'});

    expect(
      await refusal(
        api.projects.facts.setFact({
          projectId,
          key: 'Bad Key',
          label: 'x',
          value: 'x',
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new InvalidFactKeyError('Bad Key'),
    });
    expect(
      await refusal(
        api.projects.facts.setFact({
          projectId,
          key: 'rule.no-xero',
          label: ' ',
          value: 'x',
        }),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankFactLabelError()});
    expect(
      await refusal(api.projects.tags.addTag({projectId, name: 'db'})),
    ).toStrictEqual({code: 'CONFLICT', cause: new TagNameTakenError('db')});
    expect(
      (
        await refusal(
          api.projects.facts.removeFact({projectId, key: 'summary'}),
        )
      ).code,
    ).toBe('NOT_FOUND');
  });
});

describe('tasks', () => {
  it('plans a task on the workflow it picks, and moves its work items along its board', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const flow = await api.workflows.createWorkflow({name: 'Simple'});
    const column = (name: string, category: 'unstarted' | 'started' | 'done') =>
      api.workflows.columns.addColumn({workflowId: flow.id, name, category});
    const todo = await column('Todo', 'unstarted');
    const doing = await column('Doing', 'started');
    const done = await column('Done', 'done');
    for (const [from, to, name] of [
      [todo, doing, 'Start'],
      [doing, done, 'Finish'],
    ] as const) {
      await api.workflows.transitions.addTransition({
        workflowId: flow.id,
        fromColumnId: from.id,
        toColumnId: to.id,
        name,
      });
    }
    const task = await api.tasks.createTask({
      type: 'feat',
      projectId,
      title: ' Sessions ',
      goal: 'Talk to the agent',
      workflowId: flow.id,
    });
    const taskId = task.id;
    const board = await api.tasks.board.getBoard({taskId});
    const columnOf = (name: string) =>
      board?.columns.find(c => c.name === name)?.id;
    const finish = board?.transitions.find(t => t.name === 'Finish')?.id;

    await api.tasks.questions.askQuestion({
      taskId,
      text: 'Which table?',
      options: [{label: 'Reuse it'}, {label: 'A new one', description: null}],
    });
    await api.tasks.milestones.addMilestone({
      taskId,
      title: 'Backend',
      description: 'The tables',
    });
    await api.tasks.goals.addGoal({taskId, text: 'Talk to the agent'});
    expect(
      (await api.tasks.milestones.listMilestones({taskId}))[0]?.description,
    ).toBe('The tables');
    await api.tasks.milestones.updateMilestone({
      taskId,
      number: 1,
      description: 'The tables and views',
    });
    await api.tasks.goals.updateGoal({
      taskId,
      number: 1,
      description: 'Over ACP',
    });
    expect(
      (await api.tasks.milestones.listMilestones({taskId})).map(m => [
        m.title,
        m.description,
      ]),
    ).toEqual([['Backend', 'The tables and views']]);
    expect(
      (await api.tasks.goals.listGoals({taskId})).map(g => [
        g.text,
        g.description,
      ]),
    ).toEqual([['Talk to the agent', 'Over ACP']]);
    const dbTag = await api.projects.tags.addTag({projectId, name: 'db'});
    const item = await api.tasks.workItems.addWorkItem({
      taskId,
      title: 'Schema',
      milestone: 1,
      goals: [1],
      tagIds: [dbTag.id],
    });
    await api.tasks.questions.answerQuestion({
      taskId,
      number: 1,
      answer: {text: 'Reuse it, with a view'},
    });
    expect(
      await api.tasks.board.startWorkItems({taskId, numbers: [1]}),
    ).toEqual([{number: 1, started: true, reason: null}]);
    expect(
      await api.tasks.board.moveWorkItem({
        taskId,
        number: 1,
        transitionId: finish as string,
      }),
    ).toEqual({moved: true, columnId: columnOf('Done'), failure: null});
    await api.tasks.workItems.approveWorkItem({taskId, number: 1});

    expect(board?.workflow).toMatchObject({name: 'Simple', taskId});
    expect(board?.columns.map(c => c.name)).toEqual(['Todo', 'Doing', 'Done']);
    expect(task).toMatchObject({title: 'Sessions', status: 'planning'});
    expect(item).toMatchObject({number: 1, columnId: columnOf('Todo')});
    expect(await api.tasks.getTask({id: taskId})).toMatchObject({
      status: 'approved',
    });
    expect(await api.tasks.listTasks({projectId})).toEqual([
      await api.tasks.getTask({id: taskId}),
    ]);
    expect(
      (await api.tasks.questions.listQuestions({taskId})).map(q => [
        q.number,
        q.chosenOptions,
        q.customAnswer,
      ]),
    ).toEqual([[1, [], 'Reuse it, with a view']]);
    expect(
      (await api.tasks.workItems.listWorkItems({taskId})).map(w => [
        w.number,
        w.columnId,
        w.tagIds,
      ]),
    ).toEqual([[1, columnOf('Done'), [dbTag.id]]]);
    expect(
      (await api.tasks.milestones.listMilestones({taskId})).map(m => m.title),
    ).toEqual(['Backend']);
    expect(
      (await api.tasks.goals.listGoals({taskId})).map(g => g.text),
    ).toEqual(['Talk to the agent']);
  });

  it("keeps a work item's test cases and their results", async () => {
    const {task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});

    await api.tasks.testCases.addTestCase({
      taskId,
      number: 1,
      text: 'Saving a fact',
      expected: 'It is kept',
    });
    await api.tasks.testCases.addTestCase({
      taskId,
      number: 1,
      text: 'Deleting',
    });
    await api.tasks.testCases.updateTestCase({
      taskId,
      number: 1,
      testCase: 2,
      expected: 'It is gone',
    });
    await api.tasks.testCases.removeTestCase({taskId, number: 1, testCase: 1});

    expect(
      (await api.tasks.testCases.listTestCases({taskId, number: 1})).map(t => [
        t.number,
        t.text,
        t.expected,
        t.status,
      ]),
    ).toEqual([[2, 'Deleting', 'It is gone', 'untested']]);
  });

  it("gives a task a worktree of its own, and starts a work item's agent in it", async () => {
    await context.workflowService.seedDefaultWorkflow();
    const folder = repo('linkhq');
    const {task} = await taskIn(folder);
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});

    const worktree = join(dir, 'worktrees', 'LIN', 'LIN-1');
    expect(task.worktreePath).toBe(worktree);
    expect(existsSync(worktree)).toBe(true);

    await api.tasks.board.startWorkItems({taskId: task.id, numbers: [1]});

    await vi.waitFor(() => expect(agent.started).toHaveLength(1));
    expect(agent.started[0]?.options.cwd).toBe(worktree);
    expect(agent.started[0]?.options.additionalDirectories).toEqual([folder]);
    const [item] = await api.tasks.board.listWorkItems({taskId: task.id});
    expect(item).toMatchObject({number: 1, title: 'Schema'});
    expect(item?.sessions.map(s => s.columnId)).toEqual([null]);

    await api.tasks.removeTask({id: task.id});
    expect(existsSync(worktree)).toBe(false);
  });

  it("streams a task's work items, with their sessions, as they change", async () => {
    await context.workflowService.seedDefaultWorkflow();
    const {task} = await taskIn(repo('linkhq'));
    const heard: BoardWorkItem[][] = [];
    const stream = await api.tasks.board.watchBoard({taskId: task.id});
    const reading = (async () => {
      for await (const items of stream) {
        heard.push(items);
        // Stopping reading ends the subscription, as the UI does.
        if (items.length === 2) break;
      }
    })();

    await vi.waitFor(() => expect(heard).toEqual([[]]));
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Service'});
    await reading;

    expect(heard.map(items => items.map(i => i.title))).toEqual([
      [],
      ['Schema'],
      ['Schema', 'Service'],
    ]);
    expect(heard.at(-1)?.map(i => i.sessions)).toEqual([[], []]);
  });

  it('saves a board as a new workflow, which a later task can pick', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    await context.workflowService.seedDefaultWorkflow();
    const later = await api.tasks.createTask({
      type: 'feat',
      projectId,
      title: 'Boards',
    });

    const saved = await api.tasks.board.saveAsWorkflow({
      taskId: later.id,
      name: 'Mine',
    });

    expect((await api.workflows.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
      'Mine',
    ]);
    expect(
      (await api.workflows.getWorkflow({id: saved.id})).columns,
    ).toHaveLength(4);
    expect(await api.tasks.board.getBoard({taskId: task.id})).toBeNull();
  });

  it('asks a question that takes several options, and takes them with own words', async () => {
    const {task} = await taskIn(repo('linkhq'));
    const taskId = task.id;

    const question = await api.tasks.questions.askQuestion({
      taskId,
      text: 'Which agents?',
      options: [{label: 'Claude Code'}, {label: 'Codex'}],
      multiple: true,
    });
    await api.tasks.questions.answerQuestion({
      taskId,
      number: 1,
      answer: {options: [1, 0], text: 'and Gemini'},
    });

    expect(question.multiple).toBe(true);
    expect(
      (await api.tasks.questions.listQuestions({taskId})).map(q => [
        q.chosenOptions,
        q.customAnswer,
      ]),
    ).toEqual([[[0, 1], 'and Gemini']]);
  });

  it("names tasks by their project's key", async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
      key: 'LHQ',
    });

    const first = await api.tasks.createTask({
      type: 'feat',
      projectId,
      title: 'One',
    });
    const second = await api.tasks.createTask({
      type: 'feat',
      projectId,
      title: 'Two',
    });

    expect([first.key, second.key]).toEqual(['LHQ-1', 'LHQ-2']);
    expect(
      (await api.tasks.listTasks({projectId})).map(t => [t.key, t.title]),
    ).toEqual([
      ['LHQ-1', 'One'],
      ['LHQ-2', 'Two'],
    ]);
    expect(
      await refusal(
        api.projects.addProject({
          folder: repo('other'),
          baseBranch: 'dev',
          key: 'LHQ',
        }),
      ),
    ).toStrictEqual({code: 'CONFLICT', cause: new ProjectKeyTakenError('LHQ')});
    expect(
      await refusal(
        api.projects.addProject({
          folder: repo('third'),
          baseBranch: 'dev',
          key: 'lhq',
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new InvalidProjectKeyError('lhq'),
    });
  });

  it('cancels, restores and removes a task', async () => {
    const {task} = await taskIn(repo('linkhq'));

    await api.tasks.cancelTask({id: task.id});
    expect((await api.tasks.getTask({id: task.id}))?.status).toBe('cancelled');
    await api.tasks.restoreTask({id: task.id});
    expect((await api.tasks.getTask({id: task.id}))?.status).toBe('planning');
    await api.tasks.removeTask({id: task.id});
    expect(await api.tasks.getTask({id: task.id})).toBeNull();
  });

  it('gives their refusals their own codes', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    await api.tasks.questions.askQuestion({
      taskId,
      text: 'Which table?',
      options: [{label: 'Reuse it'}, {label: 'A new one'}],
    });

    expect(
      await refusal(
        api.tasks.createTask({type: 'feat', projectId, title: ' '}),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankTaskTitleError()});
    for (const type of [undefined, 'feature']) {
      expect(
        (
          await refusal(
            api.tasks.createTask({projectId, title: 'x', type} as never),
          )
        ).code,
      ).toBe('BAD_REQUEST');
    }
    expect(await api.tasks.listTasks({projectId})).toHaveLength(1);
    expect(await refusal(api.tasks.removeTask({id: 'nope'}))).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new TaskNotFoundError('nope'),
    });
    expect(
      await refusal(
        api.tasks.questions.answerQuestion({
          taskId,
          number: 1,
          answer: {options: [0, 1]},
        }),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new OneOptionOnlyError(1)});
    expect(
      (
        await refusal(
          api.tasks.questions.answerQuestion({
            taskId,
            number: 1,
            answer: {options: [3]},
          }),
        )
      ).code,
    ).toBe('BAD_REQUEST');
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    expect(
      await refusal(
        api.tasks.board.moveWorkItem({taskId, number: 1, transitionId: 'x'}),
      ),
    ).toStrictEqual({code: 'NOT_FOUND', cause: new NoBoardError(taskId)});
    expect(
      await refusal(
        api.tasks.testCases.removeTestCase({taskId, number: 1, testCase: 1}),
      ),
    ).toStrictEqual({code: 'NOT_FOUND', cause: new TestCaseNotFoundError(1)});
    expect(
      await refusal(
        api.tasks.createTask({
          type: 'feat',
          projectId,
          title: 'x',
          workflowId: 'nope',
        }),
      ),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new WorkflowNotFoundError('nope'),
    });
  });

  it("refuses the moves the person can't take, with their own codes", async () => {
    await context.workflowService.seedDefaultWorkflow();
    const {task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    const board = await api.tasks.board.getBoard({taskId});
    const way = (name: string) =>
      board?.transitions.find(t => t.name === name)?.id as string;

    expect(
      await refusal(
        api.tasks.board.moveWorkItem({
          taskId,
          number: 1,
          transitionId: way('Finish'),
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new NotManualTransitionError('Finish'),
    });
    expect(
      await refusal(
        api.tasks.board.moveWorkItem({
          taskId,
          number: 1,
          transitionId: way('Approve'),
        }),
      ),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new NotInColumnError(1, 'Approve'),
    });
    expect(
      await refusal(
        api.tasks.board.moveWorkItem({
          taskId,
          number: 1,
          transitionId: way('Changes requested'),
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new FormRequiredError('What to fix'),
    });
    expect(
      await refusal(
        api.tasks.board.commentOnWorkItem({taskId, number: 1, text: ' '}),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankCommentError()});
  });
});

describe('workflows', () => {
  it('keeps saved workflows, with their columns, transitions and actions', async () => {
    const flow = await api.workflows.createWorkflow({name: ' Bug fix '});
    const triage = await api.workflows.columns.addColumn({
      workflowId: flow.id,
      name: 'Triage',
      category: 'unstarted',
      x: 10,
      y: 20,
    });
    const fix = await api.workflows.columns.addColumn({
      workflowId: flow.id,
      name: 'Fix',
      kind: 'agent',
      prompt: 'Fix it.',
      canEdit: true,
      onEnter: [
        {
          type: 'send_prompt',
          text: 'Name the branch {task.type}/ivan-{counter}-{task.slug}.',
        },
      ],
    });
    const way = await api.workflows.transitions.addTransition({
      workflowId: flow.id,
      fromColumnId: triage.id,
      toColumnId: fix.id,
      before: [
        {type: 'run_check', command: null},
        {type: 'run_check', command: 'vp test'},
        {type: 'test_cases_passed'},
        {type: 'questions_answered'},
      ],
      after: [{type: 'send_prompt', text: 'Go.'}, {type: 'approve'}],
    });

    await api.workflows.columns.updateColumn({
      id: fix.id,
      session: 'each_time',
      color: 'pink',
      x: 300,
    });
    await api.workflows.transitions.updateTransition({
      id: way.id,
      trigger: 'auto',
      formLabel: 'Why',
    });
    await api.workflows.renameWorkflow({id: flow.id, name: 'Bugs'});

    expect(await api.workflows.listWorkflows()).toMatchObject([
      {id: flow.id, name: 'Bugs', taskId: null},
    ]);
    const saved = await api.workflows.getWorkflow({id: flow.id});
    expect(saved.columns).toMatchObject([
      {name: 'Triage', category: 'unstarted', color: 'gray', x: 10, y: 20},
      {
        name: 'Fix',
        kind: 'agent',
        color: 'pink',
        prompt: 'Fix it.',
        canEdit: true,
        session: 'each_time',
        x: 300,
        onEnter: [
          {
            type: 'send_prompt',
            text: 'Name the branch {task.type}/ivan-{counter}-{task.slug}.',
          },
        ],
      },
    ]);
    expect(saved.columns[0]?.session).toBe('item');
    expect(saved.transitions).toMatchObject([
      {
        name: 'Fix',
        trigger: 'auto',
        formLabel: 'Why',
        before: [
          {type: 'run_check', command: null},
          {type: 'run_check', command: 'vp test'},
          {type: 'test_cases_passed'},
          {type: 'questions_answered'},
        ],
        after: [{type: 'send_prompt', text: 'Go.'}, {type: 'approve'}],
      },
    ]);

    await api.workflows.transitions.removeTransition({id: way.id});
    await api.workflows.columns.removeColumn({id: fix.id});
    expect(await api.workflows.getWorkflow({id: flow.id})).toMatchObject({
      columns: [{name: 'Triage'}],
      transitions: [],
    });
    await api.workflows.removeWorkflow({id: flow.id});
    expect(await api.workflows.listWorkflows()).toEqual([]);
  });

  it('refuses an action of the wrong shape before the service sees it', async () => {
    const flow = await api.workflows.createWorkflow({name: 'Bugs'});
    const addWith = (action: unknown) =>
      api.workflows.columns.addColumn({
        workflowId: flow.id,
        name: 'Fix',
        onEnter: [action as never],
      });

    const unknown = await refusal(addWith({type: 'deploy'}));
    // A prompt says what; a check what to run, or null for nothing.
    const bare = await refusal(addWith({type: 'send_prompt'}));
    const unrun = await refusal(addWith({type: 'run_check'}));
    // Git is the agents' business now.
    const gone = await Promise.all(
      [
        {type: 'merge', into: 'main'},
        {type: 'create_worktree', name: 'x', from: 'dev'},
        {type: 'no_uncommitted_changes'},
        {type: 'has_branch'},
      ].map(async action => (await refusal(addWith(action))).code),
    );
    const prompting = await api.workflows.columns.addColumn({
      workflowId: flow.id,
      name: 'Ship',
      onEnter: [{type: 'send_prompt', text: 'Ship it.'}],
    });

    expect([unknown.code, bare.code, unrun.code, ...gone]).toEqual(
      Array.from({length: 7}, () => 'BAD_REQUEST'),
    );
    expect(prompting.onEnter).toEqual([
      {type: 'send_prompt', text: 'Ship it.'},
    ]);
    const badSession = await refusal(
      api.workflows.columns.addColumn({
        workflowId: flow.id,
        name: 'Fresh',
        session: 'fresh' as never,
      }),
    );
    expect(badSession.code).toBe('BAD_REQUEST');
    const badColor = await refusal(
      api.workflows.columns.addColumn({
        workflowId: flow.id,
        name: 'Loud',
        color: 'neon' as never,
      }),
    );
    expect(badColor.code).toBe('BAD_REQUEST');
    await api.workflows.columns.removeColumn({id: prompting.id});
    expect((await api.workflows.getWorkflow({id: flow.id})).columns).toEqual(
      [],
    );
  });

  it('gives their refusals their own codes', async () => {
    await context.workflowService.seedDefaultWorkflow();
    const {task} = await taskIn(repo('linkhq'));
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});
    const board = await api.tasks.board.getBoard({taskId: task.id});
    const [todo, doing] = board?.columns ?? [];
    const flow = await api.workflows.createWorkflow({name: 'Bugs'});

    expect(
      await refusal(api.workflows.createWorkflow({name: ' '})),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankWorkflowNameError()});
    expect(
      await refusal(api.workflows.getWorkflow({id: 'nope'})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new WorkflowNotFoundError('nope'),
    });
    expect(
      await refusal(
        api.workflows.transitions.addTransition({
          workflowId: board?.workflow.id as string,
          fromColumnId: todo?.id as string,
          toColumnId: todo?.id as string,
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new SameColumnTransitionError(),
    });
    expect(
      await refusal(
        api.workflows.transitions.addTransition({
          workflowId: board?.workflow.id as string,
          fromColumnId: todo?.id as string,
          toColumnId: doing?.id as string,
        }),
      ),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new TransitionExistsError('Todo', 'In progress'),
    });
    expect(
      await refusal(
        api.workflows.columns.removeColumn({id: todo?.id as string}),
      ),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new ColumnInUseError(todo?.id as string),
    });
    expect(
      (
        await refusal(
          api.workflows.columns.addColumn({workflowId: flow.id, name: ''}),
        )
      ).code,
    ).toBe('BAD_REQUEST');
  });
});

describe('sessions', () => {
  /** The project's session, through the API. */
  const sessionOf = async (folder: string) => {
    const {id: projectId} = await api.projects.addProject({
      folder,
      baseBranch: 'dev',
    });
    return {
      projectId,
      session: await api.sessions.getProjectSession({projectId}),
    };
  };

  /** The session's saved events, as type and data. */
  const logOf = async (sessionId: string) =>
    (await db.sessionEvents.listEventsBySession(sessionId)).map(e => [
      e.type,
      e.data,
    ]);

  /** Reads the session's stream until `until` says stop, as the UI would. */
  const watch = async (
    input: {sessionId: string; after?: number},
    until: (heard: string[]) => boolean,
  ) => {
    const heard: string[] = [];
    const stream = await api.sessions.watchEvents(input);
    const reading = (async () => {
      for await (const update of stream) {
        heard.push(
          update.type === 'event'
            ? `event ${update.event.seq} ${update.event.type}`
            : update.type === 'text'
              ? `text ${update.chunk.text}`
              : `status ${update.status} [${update.queued.join(', ')}]`,
        );
        // Stopping reading ends the subscription, as the UI does.
        if (until(heard)) break;
      }
    })();
    return {heard, reading};
  };

  it('gives a project its latest chat, idle, and keeps what the agent does in it', async () => {
    const {projectId, session} = await sessionOf(repo('linkhq'));

    expect(session).toMatchObject({projectId, status: 'idle', queued: []});
    expect(await api.sessions.getProjectSession({projectId})).toEqual(session);
    expect(
      await api.sessions.sendMessage({sessionId: session.id, text: 'hello'}),
    ).toBe('end_turn');

    expect(await logOf(session.id)).toEqual([
      ['prompt', {text: 'hello'}],
      ['message', {text: 'You said: hello', messageId: null}],
      ['stop', {stopReason: 'end_turn'}],
    ]);
  });

  it("reads what fills a session's context, keeps it in the log, and gives the last read", async () => {
    const {session} = await sessionOf(repo('linkhq'));
    expect(await api.sessions.lastContext({sessionId: session.id})).toBeNull();

    expect(await api.sessions.readContext({sessionId: session.id})).toEqual(
      SAMPLE_CONTEXT,
    );

    expect(await logOf(session.id)).toEqual([['context', SAMPLE_CONTEXT]]);
    expect(await api.sessions.lastContext({sessionId: session.id})).toEqual({
      report: SAMPLE_CONTEXT,
      at: now,
    });
    expect(
      (await refusal(api.sessions.readContext({sessionId: 'nope'}))).code,
    ).toBe('NOT_FOUND');
  });

  it('tells the agent where the person is before their text, when they have moved', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const say = (text: string, view: string) =>
      api.sessions.sendMessage({sessionId: session.id, text, view});

    await say('one', "the project's details");
    await say('two', "the project's details");
    await say('three', "TUK-3's board");

    expect(
      (await logOf(session.id)).filter(([type]) => type === 'prompt'),
    ).toEqual([
      [
        'prompt',
        {
          text: 'one',
          context: "The person is looking at the project's details.",
        },
      ],
      ['prompt', {text: 'two'}],
      [
        'prompt',
        {text: 'three', context: "The person is looking at TUK-3's board."},
      ],
    ]);
  });

  it('makes new chats for a project, and lists them oldest first', async () => {
    const {projectId, session} = await sessionOf(repo('linkhq'));

    const second = await api.sessions.createProjectSession({projectId});

    expect(second).toMatchObject({projectId, workItemId: null, status: 'idle'});
    expect(
      (await api.sessions.listProjectSessions({projectId})).map(s => s.id),
    ).toEqual([session.id, second.id]);
    expect((await api.sessions.getProjectSession({projectId})).id).toBe(
      second.id,
    );
    for (const call of [
      api.sessions.listProjectSessions({projectId: 'nope'}),
      api.sessions.createProjectSession({projectId: 'nope'}),
    ]) {
      expect(await refusal(call)).toStrictEqual({
        code: 'NOT_FOUND',
        cause: new ProjectNotFoundError('nope'),
      });
    }
  });

  it("runs the agent in the scope of the session's project", async () => {
    const folder = repo('linkhq');
    const {projectId, session} = await sessionOf(folder);
    await api.projects.facts.setFact({
      projectId,
      key: 'rule.no-xero',
      label: 'Never call Xero',
      value: 'It is production',
    });

    await api.sessions.sendMessage({sessionId: session.id, text: 'hello'});

    const [started] = agent.started;
    expect(started?.options.cwd).toBe(folder);
    expect(started?.options.systemPrompt?.text).toContain(
      '- Never call Xero Why: It is production (key: rule.no-xero)',
    );
    expect(started?.options.tools?.map(t => t.name)).toEqual([
      'get_project_details',
      'set_fact',
      'remove_fact',
      'add_tag',
      'rename_tag',
      'remove_tag',
      'list_tasks',
      'get_task',
      'create_task',
      'update_task',
      'task_merged',
      'ask_question',
      'remove_question',
      'add_milestone',
      'update_milestone',
      'add_goal',
      'update_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
      'start_work_items',
      'add_test_case',
      'update_test_case',
      'remove_test_case',
      'get_board',
      'move_work_item',
      'comment_on_work_item',
    ]);
  });

  it('streams the status, each event and the live text while the agent works', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const {heard, reading} = await watch(
      {sessionId: session.id},
      h => h.filter(line => line === 'status idle []').length === 2,
    );
    await vi.waitFor(() => expect(heard).toEqual(['status idle []']));

    await api.sessions.sendMessage({sessionId: session.id, text: 'hello'});
    await reading;

    expect(heard).toEqual([
      'status idle []',
      'status working []',
      'event 1 prompt',
      'text You ',
      'text said: ',
      'text hello',
      'event 2 message',
      'event 3 stop',
      'status idle []',
    ]);
  });

  it('streams only what came after the position it is given', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    await api.sessions.sendMessage({sessionId: session.id, text: 'hello'});

    const {heard, reading} = await watch({sessionId: session.id, after: 1}, h =>
      h.includes('event 3 stop'),
    );
    await reading;

    expect(heard).toEqual([
      'status idle []',
      'event 2 message',
      'event 3 stop',
    ]);
  });

  it('queues, interrupts, and stops every session', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const {id, projectId} = session;
    const prompts = async () =>
      (await logOf(id))
        .filter(([type]) => type === 'prompt')
        .map(([, data]) => data);
    const first = api.sessions.sendMessage({sessionId: id, text: 'wait'});
    await vi.waitFor(async () => expect(await prompts()).toHaveLength(1));
    const queued = api.sessions.sendMessage({sessionId: id, text: 'later'});
    await vi.waitFor(async () =>
      expect(
        (await api.sessions.getProjectSession({projectId})).queued,
      ).toEqual(['later']),
    );

    const now = api.sessions.sendMessage({
      sessionId: id,
      text: 'wait',
      whenBusy: 'interrupt',
    });
    expect(await first).toBe('cancelled');
    await vi.waitFor(async () => expect(await prompts()).toHaveLength(2));
    await api.sessions.stopAllSessions();

    expect(await now).toBe('cancelled');
    expect(await queued).toBe('cancelled');
    expect(await prompts()).toEqual([{text: 'wait'}, {text: 'wait'}]);
    expect((await api.sessions.getProjectSession({projectId})).status).toBe(
      'idle',
    );
  });

  it('logs a failed turn, and says when the agent needs a login', async () => {
    const {session} = await sessionOf(repo('linkhq'));

    expect(
      (
        await refusal(
          api.sessions.sendMessage({sessionId: session.id, text: 'fail'}),
        )
      ).code,
    ).toBe('INTERNAL_SERVER_ERROR');
    expect(
      await refusal(
        api.sessions.sendMessage({sessionId: session.id, text: 'login'}),
      ),
    ).toStrictEqual({
      code: 'UNAUTHORIZED',
      cause: new AgentLoginRequiredError('Log in to the agent first.'),
    });

    expect(
      (await logOf(session.id)).filter(([type]) => type === 'failed'),
    ).toEqual([
      ['failed', {reason: 'error', message: 'The agent hit an error.'}],
      [
        'failed',
        {reason: 'login_required', message: 'Log in to the agent first.'},
      ],
    ]);
  });

  it('refuses a project or a session that does not exist', async () => {
    expect(
      (await refusal(api.sessions.getProjectSession({projectId: 'nope'}))).code,
    ).toBe('NOT_FOUND');
    expect(
      await refusal(api.sessions.sendMessage({sessionId: 'nope', text: 'x'})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new SessionNotFoundError('nope'),
    });
    expect(
      await refusal(
        api.sessions.answerPermission({
          sessionId: 'nope',
          toolCallId: 'call-1',
          decision: 'allow',
        }),
      ),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new PermissionRequestNotFoundError('call-1'),
    });
  });
});
