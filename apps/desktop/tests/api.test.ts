import {execFileSync} from 'node:child_process';
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Database} from '@tukod/infra-db';
import {TRPCError} from '@trpc/server';
import type {AwilixContainer} from 'awilix';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AgentNotFoundError,
  AlreadyAGitRepoError,
  EnvNotFoundError,
  FileVersionNotFoundError,
  NotIgnoredError,
  VersionInUseError,
  VersionNameTakenError,
  BadWireError,
  BlankAgentNameError,
  type BoardTask,
  BlankCommentError,
  BlankRequestError,
  BlankTaskTitleError,
  BlankWorkflowNameError,
  ChatStartedError,
  ColumnInUseError,
  ColumnNotFoundError,
  NoBaseBranchError,
  NodeNotFoundError,
  ProjectBusyError,
  TaskClosedError,
  UnknownColumnError,
  WorkflowInUseError,
  TestCaseNotFoundError,
  UnknownNodeTypeError,
  WireNotFoundError,
  LastWorkflowError,
  WorkflowNotFoundError,
  WorkItemNotFoundError,
  WorktreeRootInProjectError,
  WorktreeRootNotWritableError,
  TaskNotFoundError,
  BlankProjectNameError,
  BlankFactLabelError,
  InvalidFactKeyError,
  InvalidProjectKeyError,
  OneOptionOnlyError,
  ProjectKeyTakenError,
  CodeCommentNotFoundError,
  SentFileNotFoundError,
  ProjectNotFoundError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  PermissionRequestNotFoundError,
  SessionNotFoundError,
  LabelNameTakenError,
  UnknownBaseBranchError,
  UnknownCodingAgentError,
  NOT_SIGNED_IN,
  OnlyColumnError,
} from '@tukod/core';
import {
  AgentImagesUnsupportedError,
  AgentLoginRequiredError,
  AgentLogoutUnsupportedError,
  type AgentTool,
  type SessionOptions,
  UnknownLoginMethodError,
} from '@tukod/infra-agent';
import {FakeAgent, SAMPLE_CONTEXT} from '@tukod/infra-agent/testing';
import {appRouter} from '../src/api/routers/api.router';
import type {Logger} from '../src/api/trpc/trpc.context';
import {createAppContainer, type Cradle} from '../src/main/container';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

let dir: string;
let container: AwilixContainer<Cradle>;
let db: Database;
let picked: string | null;
/** The folders asked for a file in, in order. */
let askedIn: Array<string | undefined>;
/** What the window was asked to do, in order. */
let windowCalls: string[];
/** The files shown in their folders, in order. */
let shown: string[];
const fileShower = {showInFolder: (path: string) => void shown.push(path)};
let agent: FakeAgent;
let logs: Array<{level: 'info' | 'error'; line: string; error?: unknown}>;
let api: ReturnType<typeof appRouter.createCaller>;

const logger: Logger = {
  info: line => logs.push({level: 'info', line}),
  error: (line, error) => logs.push({level: 'error', line, error}),
};

/**
 * The app's own wiring, as it starts: on a database in memory, with the
 * ready-made workflows saved and the workflows listening. Tasks' folders go in
 * the test's folder, and sessions run the fake agent.
 */
function app(): Promise<AwilixContainer<Cradle>> {
  return createAppContainer({
    databasePath: ':memory:',
    appVersion: '0.1.0',
    worktreeRoot: join(dir, 'worktrees'),
    homeDir: join(dir, 'home'),
    sentFileRoot: join(dir, 'sent-files'),
    scratchRoot: join(dir, 'scratch'),
    fileShower,
    folderPicker: {
      pickFolder: () => Promise.resolve(picked),
      pickFile: folder => {
        askedIn.push(folder);
        return Promise.resolve(picked);
      },
    },
    windowControls: {
      minimize: () => void windowCalls.push('minimize'),
      toggleMaximize: () => void windowCalls.push('toggleMaximize'),
      close: () => void windowCalls.push('close'),
    },
    logger,
    agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
    // Two coding agents, both run by the fake agent program.
    agentCatalog: {
      list: () => [
        {id: 'fake', name: 'Fake'},
        {id: 'gemini', name: 'Gemini'},
      ],
    },
  });
}

/** The ids of every task's sessions. */
async function taskSessions(): Promise<string[]> {
  const ids: string[] = [];
  for (const project of await db.projects.listProjects()) {
    for (const task of await db.tasks.listTasksByProject(project.id)) {
      const sessions = await db.sessions.listSessionsByTask(task.id);
      ids.push(...sessions.map(s => s.id));
    }
  }
  return ids;
}

/** A caller with its own database, for tests that break it. */
async function callerWithOwnDatabase(): Promise<{
  api: ReturnType<typeof appRouter.createCaller>;
  db: Database;
}> {
  const own = await app();
  return {api: appRouter.createCaller(own.cradle), db: own.cradle.database};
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

/** A project with a task in it, through the API, on the Default workflow. */
async function taskIn(folder: string) {
  const {id: projectId} = await api.projects.addProject({
    folder,
    baseBranch: 'dev',
  });
  const task = await api.tasks.createTask({
    type: 'feat',
    projectId,
    title: ' Sessions ',
    overview: 'Talk to the agent',
  });
  return {projectId, task};
}

/**
 * A workflow with these columns after its To do and Done, through the API,
 * and ways to add to it.
 */
async function workflowWith(
  name: string,
  columns: Array<[string, 'unstarted' | 'started' | 'done']> = [],
) {
  const flow = await api.workflows.createWorkflow({name});
  for (const [column, category] of columns) {
    await api.workflows.columns.addColumn({
      workflowId: flow.id,
      name: column,
      category,
    });
  }
  const whole = await api.workflows.getWorkflow({id: flow.id});
  /** Adds a node to it, with these settings over its type's defaults. */
  const node = (type: string, config?: Record<string, unknown>) =>
    api.workflows.nodes.addNode({
      workflowId: flow.id,
      type,
      x: 0,
      y: 0,
      config,
    });
  /** Wires one node's way out to another. */
  const wire = (from: {id: string}, port: string, to: {id: string}) =>
    api.workflows.wires.addWire({
      workflowId: flow.id,
      fromNodeId: from.id,
      fromPort: port,
      toNodeId: to.id,
    });
  const columnId = (column: string) =>
    whole.columns.find(c => c.name === column)?.id ?? '';
  return {flow, columnId, node, wire};
}

/** The task's card on its project's board, with its column's name. */
async function card(
  projectId: string,
  taskId: string,
): Promise<BoardTask & {column: string | undefined}> {
  const tasks = await api.tasks.board.listTasks({projectId});
  const board = await api.tasks.board.getBoard({projectId});
  const task = tasks.find(t => t.id === taskId) as BoardTask;
  return {
    ...task,
    column: board?.columns.find(c => c.id === task.columnId)?.name,
  };
}

/**
 * An agent that does the work items it is told to: each one left turned on
 * with its tools, worked on by `each`, and turned off; and nothing else.
 */
function doing(taskId: string, each: (number: number) => unknown = () => {}) {
  return async (text: string, {tools = []}: SessionOptions) => {
    if (!/work items|asks for changes/.test(text)) return;
    const use = (name: string, input: Record<string, unknown>) => {
      const tool = tools.find(t => t.name === name) as AgentTool;
      return tool.run(tool.input.parse(input));
    };
    for (const {number, status} of await api.tasks.workItems.listWorkItems({
      taskId,
    })) {
      if (status === 'done') continue;
      await use('start_work_item', {number});
      await each(number);
      await use('finish_work_item', {outcome: `Did W${number}.`});
    }
  };
}

/** Waits until it holds: agents' turns and real git take their time. */
const until = <T>(check: () => Promise<T>) =>
  vi.waitFor(check, {timeout: 15_000});

/** What the task's activity says, as type and who it's from, for these types. */
async function activity(taskId: string, types: string[]) {
  return (await api.tasks.listEvents({id: taskId}))
    .filter(e => types.includes(e.type))
    .map(e => ({type: e.type, author: e.author, data: e.data}));
}

/** The texts its named agents were sent, with who got them. */
async function prompts(taskId: string) {
  return (await activity(taskId, ['prompt'])).map(e => [
    e.author,
    (e.data as {text: string}).text,
  ]);
}

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  dir = mkdtempSync(join(tmpdir(), 'tukod-api-'));
  picked = null;
  askedIn = [];
  windowCalls = [];
  shown = [];
  logs = [];
  agent = new FakeAgent();
  container = await app();
  db = container.cradle.database;
  api = appRouter.createCaller(container.cradle);
});

afterEach(async () => {
  vi.useRealTimers();
  // Every agent turn the workflows started is over before the database goes.
  await vi.waitFor(async () => {
    for (const session of await taskSessions()) {
      const events = await db.sessionEvents.listEventsBySession(session);
      const prompts = events.filter(e => e.type === 'prompt').length;
      const ends = events.filter(e => e.type === 'stop').length;
      if (prompts > ends) throw new Error('An agent is still working.');
    }
  });
  await container.dispose();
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
      // The first ready-made one, until it picks another.
      workflowId: (await api.workflows.listWorkflows())[0]?.id,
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
    expect(agent.started[0]?.options.additionalDirectories).toEqual([
      docs,
      // The files sent in the chat.
      join(dir, 'sent-files', session.id),
    ]);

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

  it('asks for a file, in the folder given', async () => {
    picked = 'W:\\work\\app\\key.json';
    expect(await api.dialogs.pickFile({folder: 'W:\\work\\app'})).toBe(picked);
    picked = null;
    expect(await api.dialogs.pickFile({})).toBeNull();
    expect(askedIn).toEqual(['W:\\work\\app', undefined]);
  });
});

describe('envs and files', () => {
  /** A project that git-ignores .env and key.json, and has both. */
  async function project() {
    const folder = repo('linkhq');
    writeFileSync(join(folder, '.git', 'info', 'exclude'), '.env\nkey.json\n');
    writeFileSync(join(folder, '.env'), 'DB=shared\n');
    writeFileSync(join(folder, 'key.json'), 'real');
    const {id} = await api.projects.addProject({folder, baseBranch: 'dev'});
    return {folder, projectId: id};
  }

  it('keeps envs beside the project’s own, and gives a task the one picked', async () => {
    const {projectId} = await project();
    const {envs} = api.projects;
    const local = await envs.addEnv({projectId, name: 'Local', text: 'DB=a\n'});
    await envs.renameEnv({id: local.id, name: 'Docker'});
    await envs.saveEnv({
      id: local.id,
      files: [{path: '.env', text: 'DB=b\n'}],
    });

    expect(await envs.listEnvs({projectId})).toEqual([
      {...local, name: 'Docker'},
    ]);
    expect(await envs.readEnv({projectId, id: null})).toEqual([
      {path: '.env', text: 'DB=shared\n'},
    ]);
    expect(await envs.readEnv({projectId, id: local.id})).toEqual([
      {path: '.env', text: 'DB=b\n'},
    ]);

    const task = await api.tasks.createTask({
      projectId,
      type: 'feat',
      title: 'Sessions',
      envId: local.id,
    });
    const env = () =>
      readFileSync(join(task.worktreePath ?? '', '.env'), 'utf8');
    expect(env()).toBe('DB=b\n');
    expect(await refusal(envs.removeEnv({id: local.id}))).toEqual({
      code: 'CONFLICT',
      cause: new VersionInUseError('Docker', [task.key]),
    });

    await api.tasks.setFiles({id: task.id, envId: null});
    expect(env()).toBe('DB=shared\n');
    await envs.removeEnv({id: local.id});
    expect(await envs.listEnvs({projectId})).toEqual([]);
  });

  it('keeps versions of a file, and gives a task the one picked', async () => {
    const {projectId, folder} = await project();
    const {files} = api.projects;
    const upload = join(dir, 'mine.json');
    writeFileSync(upload, 'mine');

    const file = await files.addFile({
      projectId,
      path: join(folder, 'key.json'),
    });
    const test = await files.addVersion({
      fileId: file.id,
      name: 'Test',
      source: {upload},
    });
    const copy = await files.addVersion({
      fileId: file.id,
      name: 'Copy',
      source: {copyOf: null},
    });
    await files.renameVersion({id: copy.id, name: 'Other'});
    await files.saveVersion({id: copy.id, content: {text: 'changed'}});

    expect(await files.listFiles({projectId})).toEqual([
      {
        ...file,
        path: 'key.json',
        inProject: true,
        versions: [
          {...copy, name: 'Other', size: 7},
          {...test, size: 4},
        ],
      },
    ]);
    expect(await files.readVersion({fileId: file.id, id: copy.id})).toEqual({
      text: 'changed',
      size: 7,
    });

    const task = await api.tasks.createTask({
      projectId,
      type: 'feat',
      title: 'Sessions',
      files: [{fileId: file.id, versionId: test.id}],
    });
    const key = () =>
      readFileSync(join(task.worktreePath ?? '', 'key.json'), 'utf8');
    expect(key()).toBe('mine');
    await api.tasks.setFiles({
      id: task.id,
      files: [{fileId: file.id, versionId: copy.id}],
    });
    expect(key()).toBe('changed');

    await files.removeVersion({id: test.id});
    await api.tasks.setFiles({
      id: task.id,
      files: [{fileId: file.id, versionId: null}],
    });
    await files.removeFile({id: file.id});
    expect(await files.listFiles({projectId})).toEqual([]);
  });

  it('says what is wrong with what is asked', async () => {
    const {projectId, folder} = await project();
    const {envs, files} = api.projects;

    expect(await refusal(envs.addEnv({projectId, name: 'default'}))).toEqual({
      code: 'CONFLICT',
      cause: new VersionNameTakenError('Default'),
    });
    expect(await refusal(envs.removeEnv({id: 'nope'}))).toEqual({
      code: 'NOT_FOUND',
      cause: new EnvNotFoundError('nope'),
    });
    expect(await refusal(files.removeVersion({id: 'nope'}))).toEqual({
      code: 'NOT_FOUND',
      cause: new FileVersionNotFoundError('nope'),
    });
    writeFileSync(join(folder, 'kept.json'), '{}');
    expect(
      await refusal(files.addFile({projectId, path: 'kept.json'})),
    ).toEqual({
      code: 'BAD_REQUEST',
      cause: new NotIgnoredError('kept.json'),
    });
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
  it('keeps the facts, rules among them, and labels it is given', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });

    const dbLabel = await api.projects.labels.addLabel({projectId, name: 'db'});
    const folder = await api.projects.facts.setFact({
      projectId,
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      labelIds: [dbLabel.id],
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
        labelIds: [dbLabel.id],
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
        labelIds: [],
        position: 2,
        createdAt: now,
        updatedAt: now,
      },
    ]);
    expect(await api.projects.labels.listLabels({projectId})).toEqual([
      dbLabel,
    ]);

    await api.projects.labels.removeLabel({id: dbLabel.id});
    expect(
      (await api.projects.facts.listFacts({projectId})).map(f => f.labelIds),
    ).toEqual([[], []]);

    await api.projects.facts.removeFact({projectId, key: 'rule.no-xero'});
    await api.projects.facts.removeFact({projectId, key: 'folder.infra-db'});
    expect(await api.projects.facts.listFacts({projectId})).toEqual([]);
    expect(await api.projects.labels.listLabels({projectId})).toEqual([]);
  });

  it('gives their refusals their own codes', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    await api.projects.labels.addLabel({projectId, name: 'db'});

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
      await refusal(api.projects.labels.addLabel({projectId, name: 'db'})),
    ).toStrictEqual({code: 'CONFLICT', cause: new LabelNameTakenError('db')});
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
  it("plans a task on its project's board, and the person moves it along to done", async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const {flow, columnId} = await workflowWith('Simple', [
      ['Doing', 'started'],
    ]);
    await api.tasks.board.useWorkflow({projectId, workflowId: flow.id});
    const task = await api.tasks.createTask({
      type: 'feat',
      projectId,
      title: ' Sessions ',
      overview: 'Talk to the agent',
    });
    const taskId = task.id;
    const board = await api.tasks.board.getBoard({projectId});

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
    const dbLabel = await api.projects.labels.addLabel({projectId, name: 'db'});
    const item = await api.tasks.workItems.addWorkItem({
      taskId,
      title: 'Schema',
      milestone: 1,
      goals: [1],
      labelIds: [dbLabel.id],
    });
    await api.tasks.questions.answerQuestion({
      taskId,
      number: 1,
      answer: {text: 'Reuse it, with a view'},
    });
    // A column by its name, as an agent would, or by its id, as a drag does.
    expect(await api.tasks.board.moveTask({taskId, to: ' doing '})).toEqual({
      moved: true,
      columnId: columnId('Doing'),
      refusal: null,
    });
    expect((await api.tasks.getTask({id: taskId}))?.status).toBe('in_progress');
    expect(
      await api.tasks.board.moveTask({taskId, to: columnId('Done')}),
    ).toEqual({moved: true, columnId: columnId('Done'), refusal: null});

    expect(board?.workflow).toMatchObject({id: flow.id, name: 'Simple'});
    expect(board?.columns.map(c => c.name)).toEqual(['To do', 'Done', 'Doing']);
    expect(task).toMatchObject({
      title: 'Sessions',
      status: 'planning',
      columnId: columnId('To do'),
    });
    expect(item).toMatchObject({number: 1, status: 'todo', request: null});
    const done = await api.tasks.getTask({id: taskId});
    expect(done).toMatchObject({status: 'done', archivedAt: null});
    expect(existsSync(done?.worktreePath as string)).toBe(true);
    await api.tasks.archiveTask({id: taskId});
    expect(await api.tasks.getTask({id: taskId})).toMatchObject({
      status: 'archived',
      worktreePath: null,
      cleaning: null,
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
        w.status,
        w.labelIds,
      ]),
    ).toEqual([[1, 'todo', [dbLabel.id]]]);
    expect(
      (await activity(taskId, ['moved', 'archived'])).map(e => [
        e.author,
        e.data,
      ]),
    ).toEqual([
      [
        'tukod',
        {
          from: 'To do',
          to: 'Doing',
          colors: {from: 'gray', to: 'gray'},
          by: 'person',
        },
      ],
      [
        'tukod',
        {
          from: 'Doing',
          to: 'Done',
          colors: {from: 'gray', to: 'green'},
          by: 'person',
        },
      ],
      ['tukod', {}],
    ]);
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

  it("gives a task a folder of its own, where the workflow's named agent does its work items, then hands it over once it is in Done", async () => {
    const folder = repo('linkhq');
    const {projectId, task} = await taskIn(folder);
    const taskId = task.id;
    const own = join(dir, 'worktrees', 'LIN', 'LIN-1');
    const scratch = join(dir, 'scratch', 'LIN', 'LIN-1');
    expect(task.worktreePath).toBe(own);
    expect(existsSync(own)).toBe(true);

    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    await api.tasks.workItems.addWorkItem({taskId, title: 'Service'});
    agent.work = doing(taskId);
    // With work left it can't be reviewed, and says why.
    expect(await api.tasks.board.moveTask({taskId, to: 'Review'})).toEqual({
      moved: false,
      columnId: task.columnId,
      refusal: 'Finish first: W1 Schema, W2 Service',
    });

    expect(
      (await api.tasks.board.moveTask({taskId, to: 'In progress'})).moved,
    ).toBe(true);
    await until(async () =>
      expect((await card(projectId, taskId)).column).toBe('Review'),
    );

    const board = await api.tasks.board.getBoard({projectId});
    const reviewed = await card(projectId, taskId);
    expect(reviewed.workItems).toEqual([
      {number: 1, title: 'Schema', status: 'done'},
      {number: 2, title: 'Service', status: 'done'},
    ]);
    expect(reviewed.sessions.map(s => s.agentId)).toEqual([
      board?.agents[0]?.id,
    ]);
    expect(
      agent.started.map(s => [
        s.how,
        s.options.cwd,
        s.options.additionalDirectories,
        s.options.mode,
      ]),
    ).toEqual([
      ['new', own, [folder, scratch, join(dir, 'sent-files', taskId)], 'auto'],
    ]);
    expect(agent.started[0]?.options.systemPrompt?.text).toContain(own);
    expect(agent.started[0]?.options.systemPrompt?.text).toContain(scratch);
    expect(existsSync(scratch)).toBe(true);
    expect(agent.started[0]?.options.tools?.map(t => t.name)).toEqual([
      'get_task',
      'update_task',
      'list_envs',
      'use_env',
      'get_work_item',
      'add_work_item',
      'start_work_item',
      'finish_work_item',
      'add_test_case',
      'set_test_result',
      'list_comments',
      'finish_comment',
      'ask_question',
      'answer_question',
      'change_question',
      'remove_question',
      'pause',
      'resume',
      'request_changes',
      'move_task',
      'get_work_item_events',
    ]);

    expect((await api.tasks.board.moveTask({taskId, to: 'Done'})).moved).toBe(
      true,
    );
    await until(async () => expect(await prompts(taskId)).toHaveLength(2));
    await api.tasks.archiveTask({id: taskId});

    const told = await prompts(taskId);
    expect(told.map(([who]) => who)).toEqual(['Build', 'Build']);
    // Each only what it says: the project and task are in its instructions.
    expect(told[0]?.[1]).toBe('Do the work items of LIN-1.');
    expect(told[1]?.[1]).toContain('The person approved LIN-1.');
    expect(told[1]?.[1]).toContain('a new branch named feat/sessions');
    expect(
      (await activity(taskId, ['moved', 'archived'])).map(e => [
        e.author,
        e.type,
        (e.data as {to?: string}).to,
        (e.data as {by?: string}).by,
      ]),
    ).toEqual([
      ['tukod', 'moved', 'In progress', 'person'],
      ['tukod', 'moved', 'Review', 'workflow'],
      ['tukod', 'moved', 'Done', 'person'],
      ['tukod', 'archived', undefined, undefined],
    ]);
    expect(existsSync(own)).toBe(false);
  }, 30_000);

  it('says where the task started, and the sizes of the binary files it changes', async () => {
    const folder = repo('linkhq');
    const {task} = await taskIn(folder);
    writeFileSync(
      join(task.worktreePath as string, 'logo.png'),
      Buffer.alloc(64, 0),
    );
    const dev = execFileSync('git', ['-C', folder, 'rev-parse', 'dev'], {
      encoding: 'utf8',
    }).trim();

    const diff = await api.tasks.taskDiff({id: task.id});

    expect(task.fromBranch).toBe('dev');
    expect(diff.base).toEqual({branch: 'dev', commit: dev});
    expect(diff.binaries).toEqual([
      {path: 'logo.png', before: null, after: 64},
    ]);
  });

  it("shows a task's changes with the work item each part is from, and says what would be lost before its folder goes", async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const own = task.worktreePath as string;
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    await api.tasks.workItems.addWorkItem({taskId, title: 'Views'});
    // W1 writes two lines, and W2 changes the second and adds a file.
    agent.work = doing(taskId, number => {
      if (number === 1) {
        writeFileSync(join(own, 'schema.sql'), 'retries = 3\ntimeout = 10\n');
      } else {
        writeFileSync(join(own, 'schema.sql'), 'retries = 3\ntimeout = 20\n');
        writeFileSync(join(own, 'views.sql'), 'view\n');
      }
    });
    await api.tasks.board.moveTask({taskId, to: 'In progress'});
    await until(async () =>
      expect((await card(projectId, taskId)).column).toBe('Review'),
    );

    const diff = await api.tasks.taskDiff({id: taskId});
    expect(diff.live).toBe(true);
    // Only what is there now: not the line W1 wrote and W2 replaced.
    expect(diff.patch).toContain('+retries = 3\n+timeout = 20\n');
    expect(diff.patch).not.toContain('timeout = 10');
    expect(diff.files).toEqual([
      {
        path: 'schema.sql',
        owners: [1, 2],
        added: [
          {from: 1, to: 1, owners: [1]},
          {from: 2, to: 2, owners: [1, 2]},
        ],
        deleted: [],
      },
      {
        path: 'views.sql',
        owners: [2],
        added: [{from: 1, to: 1, owners: [2]}],
        deleted: [],
      },
    ]);

    // Its agent hands nothing over, so archiving would lose both files.
    const lost = await api.tasks.board.wouldLose({taskId});
    expect({...lost, uncommitted: [...lost.uncommitted].sort()}).toEqual({
      uncommitted: ['schema.sql', 'views.sql'],
      commitsOnNoBranch: [],
      working: [],
    });
    expect(existsSync(own)).toBe(true);

    await api.tasks.archiveTask({id: taskId});
    expect((await api.tasks.getTask({id: taskId}))?.status).toBe('archived');
    expect(existsSync(own)).toBe(false);
    // Its snapshots stay, so what it changed can still be read.
    const after = await api.tasks.taskDiff({id: taskId});
    expect(after.live).toBe(false);
    expect(after.patch).toBe(diff.patch);
    expect(after.files).toEqual(diff.files);
    // So can its files, by the blobs the patch names.
    const [, blob = ''] = /^index 0+\.\.([0-9a-f]+)$/m.exec(diff.patch) ?? [];
    expect(await api.tasks.fileText({id: taskId, blob})).toBe(
      'retries = 3\ntimeout = 20\n',
    );
  }, 30_000);

  it('does a work item again when a change to it is asked for, telling its agent in Review', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    agent.work = doing(taskId);
    await api.tasks.board.moveTask({taskId, to: 'In progress'});
    await until(async () =>
      expect((await card(projectId, taskId)).column).toBe('Review'),
    );

    expect(
      await api.tasks.board.requestChanges({
        taskId,
        items: [{number: 1, text: 'Use plural names'}],
        text: 'Add a readme',
      }),
    ).toEqual({told: ['Build']});
    await until(async () => expect(await prompts(taskId)).toHaveLength(2));
    await until(async () =>
      expect((await card(projectId, taskId)).workItems).toEqual([
        {number: 1, title: 'Schema', status: 'done'},
      ]),
    );

    expect((await card(projectId, taskId)).column).toBe('Review');
    expect(await activity(taskId, ['moved'])).toHaveLength(2);
    const told = (await prompts(taskId)).map(([, text]) => text ?? '');
    expect(told).toHaveLength(2);
    expect(told[1]).toContain('The person asks for changes on LIN-1.');
    expect(told[1]).toContain('Use plural names');
    expect(told[1]).toContain('Add a readme');
    expect(
      await refusal(api.tasks.board.requestChanges({taskId, text: ' '})),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankRequestError()});
    await api.tasks.cancelTask({id: taskId});
    expect(
      await refusal(api.tasks.board.requestChanges({taskId, text: 'More'})),
    ).toStrictEqual({
      code: 'CONFLICT',
      cause: new TaskClosedError('LIN-1', "It's cancelled. Restore it first."),
    });
  }, 30_000);

  it('refuses a drag its workflow refuses, saying why, and says so while the card is dragged', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const {flow, columnId, node, wire} = await workflowWith('Checked');
    const before = await node('before_task_moved');
    const intoDone = await node('column_is', {
      columnIds: [columnId('Done')],
      which: 'to',
    });
    const refuse = await node('refuse', {reason: 'Its tests come first.'});
    await wire(before, 'out', intoDone);
    await wire(intoDone, columnId('Done'), refuse);
    await api.tasks.board.useWorkflow({projectId, workflowId: flow.id});
    const todo = columnId('To do');
    const done = columnId('Done');

    expect(await api.tasks.board.moveChecks({taskId})).toEqual({
      [todo]: null,
      [done]: 'Its tests come first.',
    });
    expect(await api.tasks.board.moveTask({taskId, to: done})).toEqual({
      moved: false,
      columnId: todo,
      refusal: 'Its tests come first.',
    });
    expect(
      (await activity(taskId, ['move_refused'])).map(e => [e.author, e.data]),
    ).toEqual([
      [
        'tukod',
        {
          from: 'To do',
          to: 'Done',
          by: 'person',
          message: 'Its tests come first.',
        },
      ],
    ]);
    expect((await card(projectId, taskId)).attention).toMatchObject({
      kind: 'refused',
      message: 'Not moved to Done. Its tests come first.',
    });
    expect(
      await refusal(api.tasks.board.moveTask({taskId, to: 'Shipped'})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new UnknownColumnError('Shipped', ['To do', 'Done']),
    });
  });

  it("takes comments, with pictures, for the task's first agent while none has worked on it, and says who that is", async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const shot = {
      mimeType: 'image/png' as const,
      data: 'iVBORw0KGgo=',
      name: 'shot.png',
    };

    expect(await api.tasks.board.answererOf({taskId})).toBe('Build');
    await api.tasks.board.commentOnTask({
      taskId,
      text: 'Like this',
      images: [shot],
    });
    await until(async () => expect(await prompts(taskId)).toHaveLength(1));

    expect((await activity(taskId, ['comment'])).map(e => e.data)).toEqual([
      {text: 'Like this', images: [shot]},
    ]);
    const [[who, told] = []] = await prompts(taskId);
    expect(who).toBe('Build');
    expect(told).toContain('The person commented on LIN-1: Like this');
    expect((await card(projectId, taskId)).column).toBe('To do');
    expect(
      await refusal(api.tasks.board.commentOnTask({taskId, text: ' '})),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankCommentError()});
    expect(
      (
        await refusal(
          api.tasks.board.commentOnTask({
            taskId,
            text: '',
            // @ts-expect-error: not a picture
            images: [{mimeType: 'text/plain', data: 'aGk='}],
          }),
        )
      ).code,
    ).toBe('BAD_REQUEST');
  });

  it("keeps the person's comments on a task's changes, to edit and remove, and says which were asked for", async () => {
    const {task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const {codeComments, workItems, board} = api.tasks;
    await workItems.addWorkItem({taskId, title: 'Schema'});
    const comment = {
      taskId,
      path: 'src/a.ts',
      place: {
        from: {side: 'new' as const, line: 5},
        to: {side: 'new' as const, line: 5},
        numbers: {from: 5, to: 5},
        lines: ['+const a = 1;'],
      },
      item: 1,
    };
    const first = await codeComments.addComment({...comment, text: 'Why?'});
    await codeComments.addComment({...comment, text: 'Rename it.'});
    await codeComments.addComment({...comment, item: null, text: 'Hm.'});

    expect(first).toMatchObject({number: 1, item: 1, text: 'Why?'});
    await codeComments.editComment({taskId, number: 1, text: 'Why a?'});
    await codeComments.removeComment({taskId, number: 3});
    await board.requestChanges({
      taskId,
      items: [{number: 1, text: 'C2: Rename it.'}],
      comments: [2],
    });

    expect(
      (await codeComments.listComments({taskId})).map(c => [
        c.number,
        c.text,
        c.askedAt !== null,
      ]),
    ).toEqual([
      [1, 'Why a?', false],
      [2, 'Rename it.', true],
    ]);
    expect(
      await refusal(codeComments.removeComment({taskId, number: 3})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new CodeCommentNotFoundError(3),
    });
    expect(
      (await refusal(codeComments.addComment({...comment, text: ' '}))).code,
    ).toBe('BAD_REQUEST');
  });

  it('takes files with a comment, kept for the task alone, and gives them to the agent', async () => {
    const {task} = await taskIn(repo('linkhq'));
    const other = await api.tasks.createTask({
      projectId: task.projectId,
      title: 'Another',
      type: 'feat',
    });
    const taskId = task.id;
    const file = await api.sentFiles.keep({
      ownerId: taskId,
      name: 'plan.pdf',
      data: Buffer.from('the plan').toString('base64'),
    });
    expect(readFileSync(file.path, 'utf8')).toBe('the plan');

    expect(
      await refusal(
        api.tasks.board.commentOnTask({
          taskId: other.id,
          text: 'Mine?',
          files: [file.path],
        }),
      ),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new SentFileNotFoundError(file.path),
    });
    await api.tasks.board.commentOnTask({
      taskId,
      text: '',
      files: [file.path],
    });
    await until(async () => expect(await prompts(taskId)).toHaveLength(1));

    expect((await activity(taskId, ['comment'])).map(e => e.data)).toEqual([
      {text: '', files: [file]},
    ]);
    const [prompt] = await activity(taskId, ['prompt']);
    expect(prompt?.data).toMatchObject({files: [file]});
    await api.sentFiles.show({path: file.path});
    expect(shown).toEqual([file.path]);
  });

  it('holds back a Send that goes round more than five times, until the person has its agent go on', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const {flow, node, wire} = await workflowWith('Again', [
      ['Doing', 'started'],
    ]);
    const looper = await api.workflows.agents.addAgent({
      workflowId: flow.id,
      name: 'Looper',
    });
    const go = await node('send', {agentId: looper.id, text: 'Go'});
    const again = await node('send', {agentId: looper.id, text: 'Again'});
    await wire(await node('task_moved'), 'out', go);
    await wire(await node('session_finished'), 'out', again);
    await api.tasks.board.useWorkflow({projectId, workflowId: flow.id});
    const state = async () => (await card(projectId, taskId)).state;
    const sent = async () => (await prompts(taskId)).map(([, text]) => text);

    await api.tasks.board.moveTask({taskId, to: 'Doing'});
    await until(async () => expect(await state()).toBe('paused'));

    expect(await sent()).toEqual(['Go', ...Array<string>(5).fill('Again')]);
    expect((await card(projectId, taskId)).attention).toMatchObject({
      kind: 'stopped',
      message: 'Looper stopped: it went round 5 times on its own',
    });
    expect((await card(projectId, taskId)).agents).toMatchObject([
      {
        id: looper.id,
        name: 'Looper',
        running: false,
        why: 'loop',
        canContinue: true,
      },
    ]);

    // It sends what it held back, and may go round five more times.
    const byAgent = {taskId, agentId: looper.id};
    expect(await api.tasks.board.continueAgent(byAgent)).toBeNull();
    await until(async () => expect(await sent()).toHaveLength(11));
    await until(async () => expect(await state()).toBe('paused'));
    expect(await sent()).toEqual(['Go', ...Array<string>(10).fill('Again')]);
  }, 30_000);

  it('stops an agent, and has it go on once the person says', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    agent.work = () => new Promise(() => {});
    await api.tasks.board.moveTask({taskId, to: 'In progress'});
    await until(async () =>
      expect((await card(projectId, taskId)).agents).toMatchObject([
        {name: 'Build', running: true, why: null, canContinue: false},
      ]),
    );
    const [build] = (await card(projectId, taskId)).agents;
    const byAgent = {taskId, agentId: build?.id ?? ''};

    await api.tasks.board.stopAgent(byAgent);

    expect(await card(projectId, taskId)).toMatchObject({
      column: 'In progress',
      state: 'paused',
      agents: [{running: false, why: 'stopped', canContinue: true}],
    });
    agent.work = doing(taskId, () => {});
    expect(await api.tasks.board.continueAgent(byAgent)).toBeNull();
    await until(async () =>
      expect((await card(projectId, taskId)).column).toBe('Review'),
    );
  }, 30_000);

  it("streams a project's tasks, with their work items and sessions, as they change", async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const heard: BoardTask[][] = [];
    const stream = await api.tasks.board.watchBoard({projectId});
    const reading = (async () => {
      for await (const tasks of stream) {
        heard.push(tasks);
        // Stopping reading ends the subscription, as the UI does.
        if (tasks[0]?.workItems.length === 2) break;
      }
    })();

    await vi.waitFor(() => expect(heard).toHaveLength(1));
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Service'});
    await reading;

    expect(
      heard.map(tasks =>
        tasks.map(t => [t.key, t.workItems.map(i => i.title)]),
      ),
    ).toEqual([
      [['LIN-1', []]],
      [['LIN-1', ['Schema']]],
      [['LIN-1', ['Schema', 'Service']]],
    ]);
    expect(heard.at(-1)?.map(t => t.sessions)).toEqual([[]]);
  });

  it('puts a project on another workflow, its tasks in the columns of the same name, but not while its agents work', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const [standard] = await api.workflows.listWorkflows();
    const {id: workflowId} = await api.workflows.duplicateWorkflow({
      id: standard?.id ?? '',
      name: 'Mine',
    });
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    let finish = () => {};
    agent.work = doing(
      taskId,
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );
    await api.tasks.board.moveTask({taskId, to: 'In progress'});
    await until(async () => expect(await prompts(taskId)).toHaveLength(1));

    expect(
      await refusal(api.tasks.board.useWorkflow({projectId, workflowId})),
    ).toStrictEqual({code: 'CONFLICT', cause: new ProjectBusyError(['LIN-1'])});

    await until(async () => {
      finish();
      expect((await card(projectId, taskId)).column).toBe('Review');
    });
    await until(async () =>
      expect(
        (await card(projectId, taskId)).sessions.map(s => s.status),
      ).toEqual(['idle']),
    );
    await api.tasks.board.useWorkflow({projectId, workflowId});

    const board = await api.tasks.board.getBoard({projectId});
    expect(board?.workflow.name).toBe('Mine');
    expect((await card(projectId, taskId)).column).toBe('Review');
  }, 30_000);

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

  it('shows a chat what it asked, one message told with what was picked, and tells it all the answers in one', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const taskId = task.id;
    const chat = await api.sessions.getProjectSession({projectId});
    const heard: string[] = [];
    agent.work = async (text, {tools = []}) => {
      heard.push(text);
      if (text !== 'Plan it') return;
      const ask = tools.find(t => t.name === 'ask_question') as AgentTool;
      for (const question of ['Which table?', 'Which index?', 'Who?']) {
        await ask.run(ask.input.parse({task: 'LIN-1', text: question}));
      }
    };
    const {questions} = api.tasks;
    const shown = async () =>
      (await questions.listChatQuestions({sessionId: chat.id})).map(q => [
        q.taskKey,
        q.number,
        q.customAnswer,
      ]);
    await api.sessions.sendMessage({sessionId: chat.id, text: 'Plan it'});
    expect(await shown()).toEqual([
      ['LIN-1', 1, null],
      ['LIN-1', 2, null],
      ['LIN-1', 3, null],
    ]);

    await questions.answerQuestion({
      taskId,
      number: 1,
      answer: {text: 'facts'},
      together: true,
    });
    await api.sessions.sendMessage({
      sessionId: chat.id,
      text: 'Is one needed?',
      question: {taskId, number: 2},
    });
    await questions.skipQuestion({taskId, number: 3});
    expect(await shown()).toEqual([
      ['LIN-1', 1, 'facts'],
      ['LIN-1', 2, null],
      ['LIN-1', 3, null],
    ]);
    await questions.answerQuestion({
      taskId,
      number: 2,
      answer: {text: 'By name'},
      together: true,
    });

    await until(async () => expect(heard).toHaveLength(3));
    const [, asked, told] = heard;
    expect(asked).toContain('In front of them now: Q2, "Which index?".');
    expect(asked).toContain('Q1: facts');
    expect(told).toContain('- answered Q1, "Which table?": facts');
    expect(told).toContain('- answered Q2, "Which index?": By name');
    expect(told).toContain('- skipped Q3, "Who?", for now.');
    // Told, only what is still open stays there.
    expect(await shown()).toEqual([['LIN-1', 3, null]]);
  });

  it('holds back what was sent before a chat asked, until its questions are dealt with', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const chat = await api.sessions.getProjectSession({projectId});
    const heard: string[] = [];
    let ask!: () => void;
    const typed = new Promise<void>(resolve => {
      ask = resolve;
    });
    agent.work = async (text, {tools = []}) => {
      heard.push(text);
      if (text !== 'Plan it') return;
      await typed;
      const tool = tools.find(t => t.name === 'ask_question') as AgentTool;
      await tool.run(tool.input.parse({task: 'LIN-1', text: 'Which table?'}));
    };
    const planned = api.sessions.sendMessage({
      sessionId: chat.id,
      text: 'Plan it',
    });
    await until(async () => expect(heard).toEqual(['Plan it']));
    const later = api.sessions.sendMessage({
      sessionId: chat.id,
      text: 'Then start it',
    });
    ask();
    await planned;

    await until(async () =>
      expect(await api.sessions.getProjectSession({projectId})).toMatchObject({
        status: 'idle',
        queued: [{text: 'Then start it', held: true}],
      }),
    );
    expect(heard).toHaveLength(1);
    await api.tasks.questions.answerQuestion({
      taskId: task.id,
      number: 1,
      answer: {text: 'facts'},
      together: true,
    });

    expect(await later).toBe('end_turn');
    expect(heard).toEqual([
      'Plan it',
      'The person answered Q1, "Which table?": facts',
      'Then start it',
    ]);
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
    await api.tasks.deleteTask({id: task.id});
    expect(await api.tasks.getTask({id: task.id})).toBeNull();
  });

  it("removes a project with its tasks and their folders, and leaves the project's own folder", async () => {
    const folder = repo('linkhq');
    const {projectId, task} = await taskIn(folder);
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});
    const chat = await api.sessions.getProjectSession({projectId});
    const talking = api.sessions.sendMessage({
      sessionId: chat.id,
      text: 'wait',
    });
    await vi.waitFor(async () =>
      expect((await api.sessions.getProjectSession({projectId})).status).toBe(
        'working',
      ),
    );

    await api.projects.removeProject({id: projectId});

    // Its chat was stopped before it went.
    expect(await talking).toBe('cancelled');
    expect(await api.projects.listProjects()).toEqual([]);
    expect(await api.tasks.getTask({id: task.id})).toBeNull();
    expect(existsSync(join(dir, 'worktrees', 'LIN', 'LIN-1'))).toBe(false);
    expect(existsSync(folder)).toBe(true);
    expect(
      await refusal(api.projects.removeProject({id: projectId})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new ProjectNotFoundError(projectId),
    });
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
    expect(
      await refusal(
        api.tasks.createTask({
          type: 'feat',
          projectId,
          title: 'x',
          from: 'nope',
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new NoBaseBranchError('nope'),
    });
    expect(await api.tasks.listTasks({projectId})).toHaveLength(1);
    expect(await refusal(api.tasks.deleteTask({id: 'nope'}))).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new TaskNotFoundError('nope'),
    });
    expect(await refusal(api.tasks.taskDiff({id: 'nope'}))).toStrictEqual({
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
    for (const call of [
      api.tasks.listEvents({id: 'nope'}),
      api.tasks.board.moveTask({taskId: 'nope', to: 'Done'}),
      api.tasks.board.moveChecks({taskId: 'nope'}),
      api.tasks.board.answererOf({taskId: 'nope'}),
      api.tasks.board.stopAgent({taskId: 'nope', agentId: 'build'}),
      api.tasks.board.continueAgent({taskId: 'nope', agentId: 'build'}),
      api.tasks.board.wouldLose({taskId: 'nope'}),
    ]) {
      expect(await refusal(call)).toStrictEqual({
        code: 'NOT_FOUND',
        cause: new TaskNotFoundError('nope'),
      });
    }
    expect(
      await refusal(
        api.tasks.board.requestChanges({
          taskId,
          items: [{number: 9, text: 'x'}],
        }),
      ),
    ).toStrictEqual({code: 'NOT_FOUND', cause: new WorkItemNotFoundError(9)});
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    expect(
      await refusal(
        api.tasks.testCases.removeTestCase({taskId, number: 1, testCase: 1}),
      ),
    ).toStrictEqual({code: 'NOT_FOUND', cause: new TestCaseNotFoundError(1)});
    expect(
      await refusal(
        api.tasks.board.useWorkflow({projectId, workflowId: 'nope'}),
      ),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new WorkflowNotFoundError('nope'),
    });
    // A project with no workflow has no board, and no column to move to.
    await db.projects.updateProject(projectId, {workflowId: null});
    expect(await api.tasks.board.getBoard({projectId})).toBeNull();
    expect(
      await refusal(api.tasks.board.moveTask({taskId, to: 'Done'})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new UnknownColumnError('Done', []),
    });
  });
});

describe('a project’s changes', () => {
  it('tell which project an agent added a fact to', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const chat = await api.sessions.getProjectSession({projectId});
    await api.sessions.sendMessage({sessionId: chat.id, text: 'hello'});
    // The tools the chat's agent was given, run as it would run them.
    const tools = agent.started.at(-1)?.options.tools ?? [];
    const addLabel = tools.find(t => t.name === 'add_label');
    const stream = await api.projects.watchChanges();
    const heard = (async () => {
      for await (const id of stream) return id;
    })();

    await addLabel?.run(addLabel.input.parse({name: 'api'}));

    expect(await heard).toBe(projectId);
    expect(
      (await api.projects.labels.listLabels({projectId})).map(t => t.name),
    ).toEqual(['api']);
  });
});

describe('workflows', () => {
  it('lets a chat change a workflow, and tells the editor which', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const chat = await api.sessions.getProjectSession({projectId});
    await api.sessions.sendMessage({sessionId: chat.id, text: 'hello'});
    // The tools the chat's agent was given, run as it would run them.
    const tools = agent.started.at(-1)?.options.tools ?? [];
    const addColumn = tools.find(t => t.name === 'add_column');
    const [saved] = await api.workflows.listWorkflows();
    const heard: string[] = [];
    const stream = await api.workflows.watchChanges();
    const reading = (async () => {
      for await (const id of stream) {
        heard.push(id);
        break;
      }
    })();

    await addColumn?.run(
      addColumn.input.parse({workflow: 'Default', name: 'Testing'}),
    );
    await reading;

    expect(heard).toEqual([saved?.id]);
    expect(
      (await api.workflows.getWorkflow({id: saved!.id})).columns.map(
        c => c.name,
      ),
    ).toEqual(['To do', 'In progress', 'Review', 'Done', 'Testing']);
  });

  it('keeps saved workflows, with their columns, named agents, nodes and wires', async () => {
    const {flow, columnId, node, wire} = await workflowWith(' Bug fix ');
    const workflowId = flow.id;
    // A new one has a To do and a Done column, and nothing that happens yet.
    expect(await api.workflows.getWorkflow({id: workflowId})).toMatchObject({
      workflow: {name: 'Bug fix'},
      columns: [
        {name: 'To do', category: 'unstarted'},
        {name: 'Done', category: 'done'},
      ],
      agents: [],
      nodes: [],
      wires: [],
    });
    const fix = await api.workflows.columns.addColumn({
      workflowId,
      name: 'Fix',
    });
    const fixer = await api.workflows.agents.addAgent({
      workflowId,
      name: ' Fixer ',
    });
    const reviewer = await api.workflows.agents.addAgent({
      workflowId,
      name: 'Review',
      agent: 'codex',
      mode: null,
      model: 'gpt-5',
      effort: 'high',
      instructions: 'Review it.',
      autoCompact: 200_000,
    });
    const moved = await node('task_moved');
    const intoFix = await node('column_is', {columnIds: [fix.id]});
    const send = await node('send');
    const first = await wire(moved, 'out', intoFix);
    // The same wire twice is one wire.
    expect(await wire(moved, 'out', intoFix)).toEqual(first);
    await wire(intoFix, fix.id, send);

    await api.workflows.columns.updateColumn({
      id: fix.id,
      color: 'pink',
    });
    await api.workflows.agents.updateAgent({
      id: fixer.id,
      instructions: 'Fix the bug.',
    });
    await api.workflows.nodes.updateNode({
      id: send.id,
      x: 420,
      config: {agentId: fixer.id, text: 'Fix {task.key}.'},
    });
    await api.workflows.renameWorkflow({id: workflowId, name: 'Bugs'});

    expect(await api.workflows.listWorkflows()).toMatchObject([
      {name: 'Default'},
      {id: workflowId, name: 'Bugs', usedBy: 0},
    ]);
    const saved = await api.workflows.getWorkflow({id: workflowId});
    expect(saved.columns).toMatchObject([
      {id: columnId('To do'), name: 'To do'},
      {id: columnId('Done'), name: 'Done'},
      {
        id: fix.id,
        name: 'Fix',
        category: 'started',
        color: 'pink',
      },
    ]);
    expect(saved.agents).toMatchObject([
      {
        name: 'Fixer',
        agent: 'claude-code',
        mode: 'auto',
        model: null,
        effort: null,
        instructions: 'Fix the bug.',
        autoCompact: null,
      },
      {
        name: 'Review',
        agent: 'codex',
        mode: null,
        model: 'gpt-5',
        effort: 'high',
        instructions: 'Review it.',
        autoCompact: 200_000,
      },
    ]);
    // What a node isn't given is its type's default.
    expect(saved.nodes.find(n => n.id === intoFix.id)).toMatchObject({
      kind: 'condition',
      config: {columnIds: [fix.id], which: 'in'},
    });
    expect(saved.nodes.find(n => n.id === send.id)).toMatchObject({
      kind: 'action',
      x: 420,
      y: 0,
      config: {agentId: fixer.id, text: 'Fix {task.key}.'},
    });
    expect(
      saved.wires.map(w => [w.fromNodeId, w.fromPort, w.toNodeId]),
    ).toEqual([
      [moved.id, 'out', intoFix.id],
      [intoFix.id, fix.id, send.id],
    ]);
    expect(await api.workflows.problems({id: workflowId})).toEqual([]);

    // A node goes with its wires.
    await api.workflows.nodes.removeNode({id: intoFix.id});
    await api.workflows.agents.removeAgent({id: fixer.id});
    // A Send to an agent that is gone needs another.
    expect(await api.workflows.problems({id: workflowId})).toContainEqual({
      level: 'error',
      message: 'Send has no agent.',
      fix: 'Pick one of the agents.',
      nodeId: send.id,
    });
    await api.workflows.columns.removeColumn({id: fix.id});
    const after = await api.workflows.getWorkflow({id: workflowId});
    expect(after).toMatchObject({
      columns: [{name: 'To do'}, {name: 'Done'}],
      agents: [{id: reviewer.id}],
      wires: [],
    });
    expect(after.nodes.map(n => n.type)).toEqual(['task_moved', 'send']);
    await api.workflows.removeWorkflow({id: workflowId});
    expect((await api.workflows.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
    ]);
  });

  it('duplicates a saved workflow, moves its columns, says how many projects run on each, and keeps one they do', async () => {
    await taskIn(repo('linkhq'));
    const [standard] = await api.workflows.listWorkflows();
    const id = standard?.id as string;

    const copy = await api.workflows.duplicateWorkflow({id});
    await api.workflows.duplicateWorkflow({id, name: ' Bugs '});
    const {columns} = await api.workflows.getWorkflow({id: copy.id});
    await api.workflows.columns.moveColumn({
      id: columns[3]?.id as string,
      to: 1,
    });

    expect(copy.name).toBe('Default copy');
    expect(
      (await api.workflows.listWorkflows()).map(w => [w.name, w.usedBy]),
    ).toEqual([
      ['Default', 1],
      ['Default copy', 0],
      ['Bugs', 0],
    ]);
    expect(
      (await api.workflows.getWorkflow({id: copy.id})).columns.map(c => c.name),
    ).toEqual(['Done', 'To do', 'In progress', 'Review']);
    expect(await refusal(api.workflows.removeWorkflow({id}))).toStrictEqual({
      code: 'CONFLICT',
      cause: new WorkflowInUseError(id, 1),
    });
    expect(
      await refusal(api.workflows.columns.moveColumn({id: 'nope', to: 1})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new ColumnNotFoundError('nope'),
    });
    expect(
      await refusal(api.workflows.duplicateWorkflow({id: 'nope'})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new WorkflowNotFoundError('nope'),
    });
  });

  it('lists every kind of node: events, conditions and actions, and their ways out', async () => {
    const types = await api.workflows.nodeTypes();

    expect(types.map(t => [t.kind, t.type, t.ports])).toEqual([
      ['event', 'task_created', ['out']],
      ['event', 'before_task_moved', ['out']],
      ['event', 'task_moved', ['out']],
      ['event', 'session_finished', ['out']],
      ['event', 'session_stuck', ['out']],
      ['event', 'question_asked', ['out']],
      ['event', 'comment_added', ['out']],
      ['condition', 'column_is', ['other']],
      ['condition', 'moved_by', ['yes', 'no']],
      ['condition', 'agent_is', ['yes', 'no']],
      ['condition', 'task_is', ['other']],
      ['condition', 'work_items_done', ['yes', 'no']],
      ['condition', 'test_cases_pass', ['yes', 'no']],
      ['condition', 'has_label', ['yes', 'no']],
      ['condition', 'touches_files', ['yes', 'no']],
      ['condition', 'column_has_room', ['yes', 'no']],
      ['action', 'send', ['out']],
      ['action', 'move', ['out']],
      ['action', 'refuse', []],
      ['action', 'clear_session', ['out']],
    ]);
  });

  it('keeps the last saved workflow', async () => {
    const [first] = await api.workflows.listWorkflows();
    const id = first?.id as string;
    const copy = await api.workflows.duplicateWorkflow({id});
    await api.workflows.removeWorkflow({id: copy.id});

    expect(await refusal(api.workflows.removeWorkflow({id}))).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new LastWorkflowError(id),
    });
    expect((await api.workflows.listWorkflows()).map(w => w.id)).toEqual([id]);
  });

  it('refuses a setting of the wrong shape before the service sees it', async () => {
    const {flow, node} = await workflowWith('Bugs');
    const workflowId = flow.id;
    const moved = await node('task_moved');
    const send = await node('send');

    const codes = await Promise.all(
      [
        api.workflows.columns.addColumn({
          workflowId,
          name: 'Loud',
          color: 'neon' as never,
        }),
        api.workflows.columns.addColumn({
          workflowId,
          name: 'Later',
          category: 'someday' as never,
        }),
        api.workflows.agents.addAgent({
          workflowId,
          name: 'Wide',
          autoCompact: 'sometimes' as never,
        }),
        api.workflows.wires.addWire({
          workflowId,
          fromNodeId: moved.id,
          fromPort: 'maybe' as never,
          toNodeId: send.id,
        }),
        api.workflows.nodes.addNode({
          workflowId,
          type: 'send',
          x: Number.POSITIVE_INFINITY,
          y: 0,
        }),
      ].map(async call => (await refusal(call)).code),
    );

    expect(codes).toEqual(Array.from({length: 5}, () => 'BAD_REQUEST'));
    const saved = await api.workflows.getWorkflow({id: workflowId});
    expect(saved.columns.map(c => c.name)).toEqual(['To do', 'Done']);
    expect(saved.agents).toEqual([]);
    expect(saved.wires).toEqual([]);
    expect(saved.nodes).toHaveLength(2);
  });

  it('gives their refusals their own codes', async () => {
    const {projectId, task} = await taskIn(repo('linkhq'));
    const {flow, columnId, node} = await workflowWith('Bugs', [
      ['Fix', 'started'],
    ]);
    const workflowId = flow.id;
    await api.tasks.board.useWorkflow({projectId, workflowId});
    await api.tasks.board.moveTask({taskId: task.id, to: 'Fix'});
    const moved = await node('task_moved');
    const send = await node('send');
    const intoFix = await node('column_is');

    const refused = [
      [api.workflows.createWorkflow({name: ' '}), new BlankWorkflowNameError()],
      [
        api.workflows.getWorkflow({id: 'nope'}),
        new WorkflowNotFoundError('nope'),
      ],
      [api.workflows.problems({id: 'nope'}), new WorkflowNotFoundError('nope')],
      [
        api.workflows.columns.removeColumn({id: columnId('Fix')}),
        new ColumnInUseError(columnId('Fix')),
      ],
      [
        api.workflows.columns.removeColumn({id: columnId('Done')}),
        new OnlyColumnError('done'),
      ],
      [
        api.workflows.agents.addAgent({workflowId, name: ' '}),
        new BlankAgentNameError(),
      ],
      [
        api.workflows.agents.updateAgent({id: 'nope', name: 'x'}),
        new AgentNotFoundError('nope'),
      ],
      [
        api.workflows.nodes.addNode({workflowId, type: 'deploy', x: 0, y: 0}),
        new UnknownNodeTypeError('deploy'),
      ],
      [
        api.workflows.nodes.updateNode({id: 'nope', x: 1}),
        new NodeNotFoundError('nope'),
      ],
      [
        api.workflows.wires.addWire({
          workflowId,
          fromNodeId: send.id,
          fromPort: 'out',
          toNodeId: moved.id,
        }),
        new BadWireError('Nothing is wired into an event: it starts a chain.'),
      ],
      [
        api.workflows.wires.addWire({
          workflowId,
          fromNodeId: send.id,
          fromPort: 'out',
          toNodeId: send.id,
        }),
        new BadWireError("A node can't be wired to itself."),
      ],
      [
        api.workflows.wires.addWire({
          workflowId,
          fromNodeId: moved.id,
          fromPort: 'yes',
          toNodeId: intoFix.id,
        }),
        new BadWireError('On task moved has no way out called "yes".'),
      ],
      [
        api.workflows.wires.addWire({
          workflowId,
          fromNodeId: 'nope',
          fromPort: 'out',
          toNodeId: send.id,
        }),
        new NodeNotFoundError('nope'),
      ],
      [
        api.workflows.wires.removeWire({id: 'nope'}),
        new WireNotFoundError('nope'),
      ],
    ] as const;
    for (const [call, cause] of refused) {
      expect((await refusal(call)).cause).toStrictEqual(cause);
    }
    expect(
      await Promise.all(
        refused.map(async ([call]) => (await refusal(call)).code),
      ),
    ).toEqual([
      'BAD_REQUEST',
      'NOT_FOUND',
      'NOT_FOUND',
      'CONFLICT',
      'CONFLICT',
      'BAD_REQUEST',
      'NOT_FOUND',
      'BAD_REQUEST',
      'NOT_FOUND',
      'BAD_REQUEST',
      'BAD_REQUEST',
      'BAD_REQUEST',
      'NOT_FOUND',
      'NOT_FOUND',
    ]);
    expect(
      (await refusal(api.workflows.columns.addColumn({workflowId, name: ''})))
        .code,
    ).toBe('BAD_REQUEST');
  });
});

describe('coding agents', () => {
  it('lists each with what it offers, as it says itself, and keeps its defaults', async () => {
    const none = {mode: null, model: null, effort: null, autoCompact: null};
    // What the fake agent program says it offers.
    const options = {
      modes: [
        {id: 'default', name: 'Ask'},
        {id: 'auto', name: 'Auto'},
      ],
      models: [
        {id: 'opus', name: 'Opus'},
        {id: 'sonnet', name: 'Sonnet'},
      ],
      efforts: [
        {id: 'low', name: 'Low'},
        {id: 'high', name: 'High'},
      ],
    };
    const ready = {
      status: 'ready',
      problem: null,
      options,
      readAt: expect.any(Date) as Date,
      logins: [{id: 'fake-login', name: 'Log in', description: null}],
      canLogOut: true,
      version: {name: 'fake-agent', version: '1.0.0'},
      defaults: none,
    };
    // Logged in outside tukod, as each says itself.
    expect(await api.codingAgents.listAgents()).toEqual([
      {id: 'fake', name: 'Fake', ...ready},
      {id: 'gemini', name: 'Gemini', ...ready},
    ]);

    await api.codingAgents.setDefaults({agent: 'gemini', mode: 'auto'});
    await api.codingAgents.setDefaults({agent: 'gemini', autoCompact: 'off'});
    // Below 100K tokens it would compact all the time.
    expect(
      (
        await refusal(
          api.codingAgents.setDefaults({agent: 'gemini', autoCompact: 99_999}),
        )
      ).code,
    ).toBe('BAD_REQUEST');

    expect(
      (await api.codingAgents.listAgents({fresh: true})).map(a => [
        a.id,
        a.defaults,
      ]),
    ).toEqual([
      ['fake', none],
      ['gemini', {...none, mode: 'auto', autoCompact: 'off'}],
    ]);
    expect(
      await refusal(api.codingAgents.setDefaults({agent: 'codex', mode: 'x'})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new UnknownCodingAgentError('codex'),
    });
  });
});

describe('logging in to a coding agent', () => {
  it('lists how, logs in, and then the agent is ready until a turn is refused for want of a login', async () => {
    agent.needsLogin = true;

    const [before] = await api.codingAgents.listAgents();
    await api.codingAgents.login({agent: 'fake', method: 'fake-login'});
    const [after] = await api.codingAgents.listAgents();

    expect(before).toMatchObject({
      status: 'login',
      options: null,
      logins: [{id: 'fake-login', name: 'Log in', description: null}],
      version: {name: 'fake-agent', version: '1.0.0'},
    });
    expect(agent.loggedInWith).toEqual(['fake-login']);
    expect(after).toMatchObject({status: 'ready', problem: null});
    expect(
      await refusal(api.codingAgents.login({agent: 'fake', method: 'api-key'})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new UnknownLoginMethodError('api-key'),
    });

    // Its login expires: a turn is refused, and it needs one again, even of
    // an agent that can't say so itself.
    agent.saysLogin = false;
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const session = await api.sessions.getProjectSession({projectId});
    await refusal(
      api.sessions.sendMessage({sessionId: session.id, text: 'login'}),
    );
    await vi.waitFor(async () =>
      expect((await api.codingAgents.listAgents())[0]).toMatchObject({
        status: 'login',
        problem: NOT_SIGNED_IN,
      }),
    );
  });
});

describe('logging out of a coding agent', () => {
  it("logs out, and then the agent needs its login; refuses one that can't be", async () => {
    await api.codingAgents.login({agent: 'fake', method: 'fake-login'});

    await api.codingAgents.logout({agent: 'fake'});

    expect(agent.loggedOut).toBe(1);
    expect((await api.codingAgents.listAgents())[0]).toMatchObject({
      id: 'fake',
      status: 'login',
      canLogOut: true,
    });
    agent.canLogOut = false;
    expect(
      await refusal(api.codingAgents.logout({agent: 'fake'})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new AgentLogoutUnsupportedError(),
    });
    expect(
      (await refusal(api.codingAgents.logout({agent: 'codex'}))).code,
    ).toBe('NOT_FOUND');
  });
});

describe('app settings', () => {
  it("keeps how tukod looks and where new tasks' folders go, refusing a folder in a project", async () => {
    const own = join(dir, 'worktrees');
    const elsewhere = join(dir, 'elsewhere');
    const folder = repo('linkhq');
    const project = await api.projects.addProject({folder, baseBranch: 'dev'});

    expect(await api.settings.getSettings()).toEqual({
      theme: 'dark',
      textSize: 'normal',
      codeFont: {family: 'Iosevka', size: 14, weight: 'medium'},
      diffFont: null,
      reduceMotion: null,
      worktreeRoot: own,
      defaultWorktreeRoot: own,
    });
    await api.settings.updateLook({theme: 'wove', reduceMotion: true});
    await api.settings.updateLook({textSize: 'large'});
    const diffFont = {family: 'Fira Code', size: 16, weight: 'bold'} as const;
    await api.settings.updateLook({diffFont});
    expect(
      (
        await refusal(
          api.settings.updateLook({diffFont: {...diffFont, size: 21}}),
        )
      ).code,
    ).toBe('BAD_REQUEST');
    await api.settings.setWorktreeRoot({path: elsewhere});
    const task = await api.tasks.createTask({
      type: 'feat',
      projectId: project.id,
      title: 'Sessions',
    });

    expect(await api.settings.getSettings()).toEqual({
      theme: 'wove',
      textSize: 'large',
      codeFont: {family: 'Iosevka', size: 14, weight: 'medium'},
      diffFont,
      reduceMotion: true,
      worktreeRoot: elsewhere,
      defaultWorktreeRoot: own,
    });
    expect(task.worktreePath).toBe(
      join(elsewhere, project.key, `${project.key}-1`),
    );
    const inside = join(folder, 'worktrees');
    expect(
      await refusal(api.settings.setWorktreeRoot({path: inside})),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new WorktreeRootInProjectError(inside),
    });
    // A file where the folder would be: nothing can be written in it.
    const file = join(dir, 'not-a-folder');
    writeFileSync(file, '');
    expect(
      await refusal(api.settings.setWorktreeRoot({path: file})),
    ).toStrictEqual({
      code: 'FORBIDDEN',
      cause: new WorktreeRootNotWritableError(file),
    });
    expect(
      (await api.settings.setWorktreeRoot({path: null})).worktreeRoot,
    ).toBe(own);
  });
});

describe('about', () => {
  it("says tukod's version, where its database is and its own folder, and shows the database in its folder", async () => {
    expect(await api.about.about()).toEqual({
      version: '0.1.0',
      databasePath: ':memory:',
      homeDir: join(dir, 'home'),
    });

    await api.about.showDatabase();

    expect(shown).toEqual([':memory:']);
  });
});

describe('search', () => {
  it('finds what is in every project, and the questions that wait', async () => {
    const {projectId, task} = await taskIn(repo('app'));
    const {id: taskId} = task;
    await api.tasks.updateTask({id: taskId, title: 'Zebra crossing'});
    await db.questions.createQuestion({
      taskId,
      text: 'How wide?',
      options: [],
      multiple: false,
    });

    expect(await api.search.search({words: 'zeb', projectId: null})).toEqual([
      expect.objectContaining({
        kind: 'task',
        id: taskId,
        title: 'Zebra crossing',
      }),
    ]);
    expect(await api.search.listWaiting({projectId})).toEqual([
      expect.objectContaining({
        kind: 'question',
        title: 'How wide?',
        status: 'open',
      }),
    ]);
    expect(await api.search.listFound({ids: ['gone', taskId]})).toEqual([
      expect.objectContaining({kind: 'task', id: taskId}),
    ]);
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
              : `status ${update.status} [${update.queued.map(q => q.text).join(', ')}]`,
        );
        // Stopping reading ends the subscription, as the UI does.
        if (until(heard)) break;
      }
    })();
    return {heard, reading};
  };

  it("lists every project's sessions while they work or wait on you, and tells each change", async () => {
    const {projectId, session} = await sessionOf(repo('linkhq'));
    const project = await db.projects.getProject(projectId);
    const heard: string[][] = [];
    const stream = await api.sessions.watchRunning();
    const reading = (async () => {
      for await (const list of stream) {
        heard.push(list.map(s => `${s.sessionId} ${s.status}`));
        // Stopping reading ends the subscription, as the UI does.
        if (list.some(s => s.status === 'waiting')) break;
      }
    })();

    const turn = api.sessions.sendMessage({
      sessionId: session.id,
      text: 'ask edit',
    });
    await vi.waitFor(async () =>
      expect(await api.sessions.listRunning()).toEqual([
        {
          sessionId: session.id,
          status: 'waiting',
          project: {id: projectId, key: project?.key, name: project?.name},
          task: null,
          agent: null,
          workItem: null,
        },
      ]),
    );
    await api.sessions.stopSession({sessionId: session.id});
    await turn;
    await reading;

    expect(await api.sessions.listRunning()).toEqual([]);
    // It may hear the turn working before it waits, or only once it waits.
    expect(heard[0]).toEqual([]);
    expect(heard.at(-1)).toEqual([`${session.id} waiting`]);
  });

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

  it("sends pictures with a message, and refuses what isn't a picture, or pictures to an agent that can't see them", async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const shot = {
      mimeType: 'image/png' as const,
      data: 'iVBORw0KGgo=',
      name: 'shot.png',
    };

    await api.sessions.sendMessage({
      sessionId: session.id,
      text: 'what is this',
      images: [shot],
    });

    expect(
      (await logOf(session.id)).filter(([type]) => type === 'prompt'),
    ).toEqual([
      [
        'prompt',
        expect.objectContaining({text: 'what is this', images: [shot]}),
      ],
    ]);
    expect(
      (
        await refusal(
          api.sessions.sendMessage({
            sessionId: session.id,
            text: 'and this',
            // @ts-expect-error: not a picture
            images: [{mimeType: 'text/html', data: 'PGI+'}],
          }),
        )
      ).code,
    ).toBe('BAD_REQUEST');

    const {session: other} = await sessionOf(repo('pixel'));
    agent.canSeeImages = false;
    expect(
      await refusal(
        api.sessions.sendMessage({
          sessionId: other.id,
          text: 'look',
          images: [shot],
        }),
      ),
    ).toStrictEqual({
      code: 'BAD_REQUEST',
      cause: new AgentImagesUnsupportedError(),
    });
  });

  it('sends files with a message, and drops one taken off before it was sent', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const keep = (name: string) =>
      api.sentFiles.keep({ownerId: session.id, name, data: 'aGk='});
    const [sent, off] = [await keep('a.txt'), await keep('b.txt')];

    await api.sentFiles.drop({ownerId: session.id, path: off.path});
    await api.sessions.sendMessage({
      sessionId: session.id,
      text: 'read it',
      files: [sent.path],
    });

    expect(existsSync(off.path)).toBe(false);
    expect(
      (await logOf(session.id)).filter(([type]) => type === 'prompt'),
    ).toEqual([
      ['prompt', expect.objectContaining({text: 'read it', files: [sent]})],
    ]);
    expect(
      await refusal(api.sentFiles.show({path: join(dir, 'other.txt')})),
    ).toStrictEqual({
      code: 'NOT_FOUND',
      cause: new SentFileNotFoundError(join(dir, 'other.txt')),
    });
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

    expect(second).toMatchObject({projectId, taskId: null, status: 'idle'});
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

  it('makes a chat with no project, listed apart from the projects’ chats', async () => {
    const {projectId, session} = await sessionOf(repo('linkhq'));

    const home = await api.sessions.createProjectSession({projectId: null});

    expect(home).toMatchObject({projectId: null, taskId: null, status: 'idle'});
    expect(
      (await api.sessions.listProjectSessions({projectId: null})).map(
        s => s.id,
      ),
    ).toEqual([home.id]);
    expect(
      (await api.sessions.listProjectSessions({projectId})).map(s => s.id),
    ).toEqual([session.id]);
    expect((await api.sessions.getProjectSession({projectId: null})).id).toBe(
      home.id,
    );
  });

  it('makes a chat on the coding agent asked for, and changes its settings, keeping its coding agent once it has started', async () => {
    const {projectId} = await sessionOf(repo('linkhq'));
    await api.codingAgents.setDefaults({agent: 'gemini', model: 'sonnet'});

    const chat = await api.sessions.createProjectSession({
      projectId,
      agent: 'gemini',
    });
    await api.sessions.updateChat({sessionId: chat.id, effort: 'high'});
    await api.sessions.sendMessage({sessionId: chat.id, text: 'hello'});
    await api.sessions.updateChat({sessionId: chat.id, mode: 'auto'});

    expect(agent.started.at(-1)?.options).toMatchObject({
      model: 'sonnet',
      effort: 'high',
    });
    expect(agent.sessions.at(-1)?.modes).toEqual(['auto']);
    expect(
      await refusal(
        api.sessions.updateChat({sessionId: chat.id, agent: 'fake'}),
      ),
    ).toStrictEqual({code: 'CONFLICT', cause: new ChatStartedError(chat.id)});
    expect(
      (await api.sessions.listProjectSessions({projectId})).find(
        s => s.id === chat.id,
      ),
    ).toMatchObject({
      agent: 'gemini',
      mode: 'auto',
      model: null,
      effort: 'high',
    });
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
      '- Never call Xero: It is production (key: rule.no-xero)',
    );
    expect(started?.options.tools?.map(t => t.name)).toEqual([
      'get_project_details',
      'set_fact',
      'remove_fact',
      'add_label',
      'rename_label',
      'remove_label',
      'add_env',
      'read_env',
      'update_env',
      'remove_env',
      'add_file',
      'remove_file',
      'add_file_version',
      'update_file_version',
      'remove_file_version',
      'list_tasks',
      'get_task',
      'list_comments',
      'create_task',
      'update_task',
      'list_envs',
      'ask_question',
      'answer_question',
      'change_question',
      'remove_question',
      'add_milestone',
      'update_milestone',
      'add_goal',
      'update_goal',
      'add_work_item',
      'update_work_item',
      'remove_work_item',
      'add_test_case',
      'update_test_case',
      'remove_test_case',
      'get_board',
      'move_task',
      'archive_task',
      'request_changes',
      'comment_on_task',
      'list_workflows',
      'get_workflow',
      'list_node_types',
      'create_workflow',
      'duplicate_workflow',
      'rename_workflow',
      'remove_workflow',
      'add_column',
      'update_column',
      'remove_column',
      'add_named_agent',
      'update_named_agent',
      'remove_named_agent',
      'add_node',
      'update_node',
      'remove_node',
      'add_wire',
      'remove_wire',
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

  it('sends a queued message now, and drops another', async () => {
    const {session} = await sessionOf(repo('linkhq'));
    const sessionId = session.id;
    const say = (text: string, id: string) =>
      api.sessions.sendMessage({sessionId, text, id});
    const said = async () =>
      (await logOf(sessionId))
        .filter(([type]) => type === 'prompt')
        .map(([, data]) => data);
    const first = say('wait', 'm1');
    await vi.waitFor(async () => expect(await said()).toHaveLength(1));
    const dropped = say('one', 'm2');
    const next = say('two', 'm3');

    await api.sessions.removeQueued({sessionId, messageId: 'm2'});
    await api.sessions.sendQueuedNow({sessionId, messageId: 'm3'});

    expect(await Promise.all([first, dropped, next])).toEqual([
      'cancelled',
      'cancelled',
      'end_turn',
    ]);
    expect(await said()).toEqual([
      {text: 'wait', id: 'm1'},
      {text: 'two', id: 'm3'},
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
        (await api.sessions.getProjectSession({projectId})).queued.map(
          q => q.text,
        ),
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
