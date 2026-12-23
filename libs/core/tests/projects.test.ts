import {execFileSync} from 'node:child_process';
import {existsSync, mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {servicesFor} from './services';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectNotFoundError,
  ProjectService,
  UnknownBaseBranchError,
} from '../src/index';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

let dir: string;
let db: Database;
let services: ReturnType<typeof servicesFor>;
let projects: ProjectService;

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

/** A repo with one commit on `main`, the given branches, and a `src` folder. */
function repo(name: string, branches: string[] = []): string {
  const folder = join(dir, name);
  run(dir, 'init', '--quiet', '--initial-branch', 'main', folder);
  run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  for (const branch of branches) run(folder, 'branch', branch);
  mkdirSync(join(folder, 'src'));
  return folder;
}

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
  dir = mkdtempSync(join(tmpdir(), 'tukod-projects-'));
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: join(dir, 'worktrees')});
  projects = services.projectService;
});

afterEach(async () => {
  vi.useRealTimers();
  await db.close();
  rmSync(dir, {recursive: true, force: true});
});

describe('inspect', () => {
  it("gives a folder's repo and its branches, to pick the base from", async () => {
    const folder = repo('linkhq', ['dev']);

    expect(await projects.inspectFolder(join(folder, 'src'))).toEqual({
      root: folder,
      branches: ['dev', 'main'],
    });
  });

  it('refuses a folder in no repo', async () => {
    await expect(projects.inspectFolder(dir)).rejects.toStrictEqual(
      new NotAGitRepoError(dir),
    );
  });
});

describe('add', () => {
  it('adds the whole repo, named after its folder', async () => {
    const folder = repo('linkhq', ['dev']);

    const project = await projects.addProject({
      folder: join(folder, 'src'),
      baseBranch: 'dev',
    });

    expect(project).toEqual({
      id: project.id,
      name: 'linkhq',
      key: 'LIN',
      path: folder,
      folders: [],
      baseBranch: 'dev',
      workflowId: null,
      envLogins: [],
      createdAt: now,
      updatedAt: now,
    });
    expect(await projects.listProjects()).toEqual([project]);
  });

  it('runs on the first workflow, and stays on it when a new one is made', async () => {
    const {workflowService} = services;
    await workflowService.seedWorkflows();
    const [first] = await workflowService.listWorkflows();

    const {id} = await projects.addProject({folder: repo('kit')});
    await workflowService.createWorkflow('Mine');

    expect(first?.name).toBe('Default');
    expect((await projects.getProject(id))?.workflowId).toBe(first?.id);
  });

  it('takes the name it is given, trimmed', async () => {
    const folder = repo('hq-be', ['dev']);

    const project = await projects.addProject({
      folder,
      baseBranch: 'dev',
      name: '  LinkHQ backend ',
    });

    expect(project.name).toBe('LinkHQ backend');
  });

  it('refuses a folder in no repo', async () => {
    await expect(
      projects.addProject({folder: dir, baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new NotAGitRepoError(dir));
  });

  it('refuses a base branch the repo does not have', async () => {
    const folder = repo('linkhq');

    await expect(
      projects.addProject({folder, baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new UnknownBaseBranchError(folder, 'dev'));
    expect(await projects.listProjects()).toEqual([]);
  });

  it('refuses a repo that is already a project, from any folder in it', async () => {
    const folder = repo('linkhq', ['dev']);
    await projects.addProject({folder, baseBranch: 'dev'});

    await expect(
      projects.addProject({folder: join(folder, 'src'), baseBranch: 'main'}),
    ).rejects.toStrictEqual(new ProjectAlreadyAddedError(folder));
    expect(await projects.listProjects()).toHaveLength(1);
  });
});

describe('create', () => {
  it('makes the folder a new repo on the base branch', async () => {
    const folder = join(dir, 'pixel-tool');

    const project = await projects.createProject({folder, baseBranch: 'dev'});

    expect(project).toEqual({
      id: project.id,
      name: 'pixel-tool',
      key: 'PIX',
      path: folder,
      folders: [],
      baseBranch: 'dev',
      workflowId: null,
      envLogins: [],
      createdAt: now,
      updatedAt: now,
    });
    run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
    expect(await projects.inspectFolder(folder)).toEqual({
      root: folder,
      branches: ['dev'],
    });
  });

  it('refuses a folder that is already in a repo', async () => {
    const folder = repo('linkhq');

    await expect(
      projects.createProject({folder: join(folder, 'src'), baseBranch: 'dev'}),
    ).rejects.toStrictEqual(new AlreadyAGitRepoError(join(folder, 'src')));
    expect(await projects.listProjects()).toEqual([]);
  });

  it('refuses a blank name before making anything', async () => {
    const folder = join(dir, 'pixel-tool');

    await expect(
      projects.createProject({folder, baseBranch: 'dev', name: '  '}),
    ).rejects.toStrictEqual(new BlankProjectNameError());
    expect(existsSync(folder)).toBe(false);
  });
});

describe('list and get', () => {
  it('lists projects by name and gets one by id', async () => {
    await projects.addProject({
      folder: repo('linkhq', ['dev']),
      baseBranch: 'dev',
    });
    const kit = await projects.addProject({
      folder: repo('kit'),
      baseBranch: 'main',
    });

    expect((await projects.listProjects()).map(p => p.name)).toEqual([
      'kit',
      'linkhq',
    ]);
    expect(await projects.getProject(kit.id)).toEqual(kit);
    expect(await projects.getProject('nope')).toBeNull();
  });
});

describe('update', () => {
  it('renames a project, trimmed', async () => {
    const {id} = await projects.addProject({
      folder: repo('kit'),
      baseBranch: 'main',
    });

    await projects.updateProject(id, {name: ' Kit '});

    expect((await projects.getProject(id))?.name).toBe('Kit');
  });

  it('refuses a blank name and keeps the old one', async () => {
    const {id} = await projects.addProject({
      folder: repo('kit'),
      baseBranch: 'main',
    });

    await expect(projects.updateProject(id, {name: ' '})).rejects.toStrictEqual(
      new BlankProjectNameError(),
    );
    expect((await projects.getProject(id))?.name).toBe('kit');
  });

  it('refuses a project that does not exist', async () => {
    await expect(
      projects.updateProject('nope', {name: 'Kit'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('nope'));
  });
});

describe('other folders', () => {
  it("are given when a project is added or made, changed later, and handed to the project's session", async () => {
    const folder = repo('kit');
    const docs = join(dir, 'docs');
    const art = join(dir, 'art');
    const made = join(dir, 'made');

    const {id} = await projects.addProject({
      folder,
      baseBranch: 'main',
      folders: [docs, folder, docs, ' '],
    });
    const created = await projects.createProject({
      folder: made,
      baseBranch: 'dev',
      folders: [art],
    });

    expect((await projects.getProject(id))?.folders).toEqual([docs]);
    expect(created.folders).toEqual([art]);
    const options = await projects.sessionOptions(id);
    expect(options.cwd).toBe(folder);
    expect(options.additionalDirectories).toEqual([docs]);
    expect(options.systemPrompt?.text).toContain(`Other folders: ${docs}`);

    await projects.updateProject(id, {folders: [art, docs]});
    expect((await projects.sessionOptions(id)).additionalDirectories).toEqual([
      art,
      docs,
    ]);
  });
});

describe('remove', () => {
  it('forgets the project and leaves its folder alone', async () => {
    const folder = repo('kit');
    const {id} = await projects.addProject({folder, baseBranch: 'main'});

    await projects.removeProject(id);

    expect(await projects.listProjects()).toEqual([]);
    expect(await projects.inspectFolder(folder)).toEqual({
      root: folder,
      branches: ['main'],
    });
  });

  it("removes its tasks' worktrees with it, and leaves its branches", async () => {
    const folder = repo('kit');
    const {id} = await projects.addProject({folder, baseBranch: 'main'});
    const task = await services.taskService.createTask(id, {
      type: 'feat',
      title: 'Sessions',
    });
    const worktree = task.worktreePath as string;
    execFileSync('git', [
      '-C',
      worktree,
      'checkout',
      '--quiet',
      '-b',
      'feat/x',
    ]);

    await projects.removeProject(id);

    expect(await projects.listProjects()).toEqual([]);
    expect(existsSync(worktree)).toBe(false);
    const listed = execFileSync('git', ['-C', folder, 'worktree', 'list'], {
      encoding: 'utf8',
    });
    expect(listed).not.toContain(task.key);
    expect(
      execFileSync('git', ['-C', folder, 'branch', '--list', 'feat/x'], {
        encoding: 'utf8',
      }),
    ).toContain('feat/x');
  });

  it('refuses a project that does not exist', async () => {
    await expect(projects.removeProject('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});
