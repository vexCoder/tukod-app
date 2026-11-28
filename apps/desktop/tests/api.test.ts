import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {TRPCError} from '@trpc/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AgentHost,
  AlreadyAGitRepoError,
  BlankProjectNameError,
  BlankFactLabelError,
  FactService,
  InvalidFactKeyError,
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
import {FakeAgent} from '@tukod/infra-agent/testing';
import {appRouter} from '../src/api/routers/api.router';
import type {ApiContext, Logger} from '../src/api/trpc/trpc.context';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

let dir: string;
let db: Database;
let picked: string | null;
let agent: FakeAgent;
let logs: Array<{level: 'info' | 'error'; line: string; error?: unknown}>;
let api: ReturnType<typeof appRouter.createCaller>;

const logger: Logger = {
  info: line => logs.push({level: 'info', line}),
  error: (line, error) => logs.push({level: 'error', line, error}),
};

/** Every service the API uses, on the given database. */
function contextFor(database: Database): ApiContext {
  const repositories = {
    projectRepository: database.projects,
    factRepository: database.facts,
    tagRepository: database.tags,
    sessionRepository: database.sessions,
    sessionEventRepository: database.sessionEvents,
  };
  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  const projectService = new ProjectService({
    ...repositories,
    git: new Git(),
    factService,
    tagService,
  });
  return {
    projectService,
    factService,
    tagService,
    sessionService: new SessionService({
      ...repositories,
      projectService,
      agentHost: new AgentHost({
        agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
      }),
    }),
    folderPicker: {pickFolder: () => Promise.resolve(picked)},
    logger,
  };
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

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  dir = mkdtempSync(join(tmpdir(), 'tukod-api-'));
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  picked = null;
  logs = [];
  agent = new FakeAgent();
  api = appRouter.createCaller(contextFor(db));
});

afterEach(async () => {
  vi.useRealTimers();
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
      path: folder,
      baseBranch: 'dev',
      createdAt: now,
    });
    expect(await api.projects.listProjects()).toEqual([project]);
    expect(await api.projects.getProject({id: project.id})).toEqual(project);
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
      },
      {
        id: rule.id,
        projectId,
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It costs money',
        tagIds: [],
        position: 2,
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

  it('gives a project one session, idle, and keeps what the agent does in it', async () => {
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
