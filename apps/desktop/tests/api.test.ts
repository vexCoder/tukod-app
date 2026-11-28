import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {TRPCError} from '@trpc/server';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  BlankRuleTextError,
  FactService,
  InvalidFactKeyError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectService,
  RuleService,
  TagNameTakenError,
  TagService,
  UnknownBaseBranchError,
} from '@tukod/core';
import {appRouter} from '../src/api/routers/api.router';
import type {ApiContext, Logger} from '../src/api/trpc/trpc.context';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

let dir: string;
let db: Database;
let picked: string | null;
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
    ruleRepository: database.rules,
    tagRepository: database.tags,
  };
  return {
    projectService: new ProjectService({...repositories, git: new Git()}),
    factService: new FactService(repositories),
    ruleService: new RuleService(repositories),
    tagService: new TagService(repositories),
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
      facts: [],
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
  it('keeps the facts, rules and tags it is given', async () => {
    const {id: projectId} = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });

    const dbTag = await api.projects.tags.addTag({projectId, name: 'db'});
    await api.projects.facts.setFact({
      projectId,
      key: 'folder.infra-db',
      label: 'libs/infra-db/',
      value: 'the database',
      tagIds: [dbTag.id],
    });
    const rule = await api.projects.rules.addRule({
      projectId,
      text: 'Never call Xero',
      why: 'It is production',
    });
    await api.projects.rules.updateRule({id: rule.id, why: 'It costs money'});

    expect((await api.projects.getProject({id: projectId}))?.facts).toEqual([
      {
        key: 'folder.infra-db',
        label: 'libs/infra-db/',
        value: 'the database',
        tagIds: [dbTag.id],
      },
    ]);
    expect(await api.projects.rules.listRules({projectId})).toEqual([
      {...rule, why: 'It costs money'},
    ]);
    expect(await api.projects.tags.listTags({projectId})).toEqual([dbTag]);

    await api.projects.tags.removeTag({id: dbTag.id});
    await api.projects.rules.removeRule({id: rule.id});
    await api.projects.facts.removeFact({projectId, key: 'folder.infra-db'});

    expect((await api.projects.getProject({id: projectId}))?.facts).toEqual([]);
    expect(await api.projects.rules.listRules({projectId})).toEqual([]);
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
        api.projects.rules.addRule({projectId, text: ' ', why: 'x'}),
      ),
    ).toStrictEqual({code: 'BAD_REQUEST', cause: new BlankRuleTextError()});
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
