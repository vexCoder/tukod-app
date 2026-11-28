import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {AwilixContainer} from 'awilix';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {appRouter} from '../src/api/routers/api.router';
import {createAppContainer, type Cradle} from '../src/main/container';

const silent = {info: () => {}, error: () => {}};

let dir: string;
let container: AwilixContainer<Cradle> | null;

/** A repo with one commit on `main` and a `dev` branch. */
function repo(name: string): string {
  const folder = join(dir, name);
  const git = (...args: string[]) =>
    execFileSync(
      'git',
      ['-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args],
      {stdio: 'pipe'},
    );
  git('init', '--quiet', '--initial-branch', 'main', folder);
  git('-C', folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  git('-C', folder, 'branch', 'dev');
  return folder;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-container-'));
  container = null;
});

afterEach(async () => {
  await container?.dispose();
  rmSync(dir, {recursive: true, force: true});
});

describe('the app container', () => {
  it('serves every API call from its cradle', async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      folderPicker: {pickFolder: () => Promise.resolve('W:\\work\\app')},
      logger: silent,
    });
    const api = appRouter.createCaller(container.cradle);
    const folder = repo('linkhq');

    const project = await api.projects.addProject({folder, baseBranch: 'dev'});

    expect(await api.projects.listProjects()).toEqual([project]);
    expect(await api.dialogs.pickFolder()).toBe('W:\\work\\app');
  });

  it('hands every call the same services', async () => {
    container = await createAppContainer({
      databasePath: ':memory:',
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      logger: silent,
    });

    expect(container.cradle.projectService).toBe(
      container.cradle.projectService,
    );
    expect(container.cradle.projectRepository).toBe(
      container.cradle.database.projects,
    );
  });

  it('closes the database when disposed', async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      logger: silent,
    });
    const api = appRouter.createCaller(container.cradle);
    await api.projects.listProjects();

    await container.dispose();

    await expect(api.projects.listProjects()).rejects.toBeInstanceOf(Error);
    container = null;
  });
});
