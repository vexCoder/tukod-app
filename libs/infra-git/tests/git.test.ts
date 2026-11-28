import {execFileSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {Git} from '../src/index';

let dir: string;
const git = new Git();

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

/** A repo with one commit on `main`, and the given branches. */
function repo(name: string, branches: string[] = []): string {
  const folder = join(dir, name);
  run(dir, 'init', '--quiet', '--initial-branch', 'main', folder);
  run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  for (const branch of branches) run(folder, 'branch', branch);
  return folder;
}

beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-git-'));
});

afterEach(() => {
  rmSync(dir, {recursive: true, force: true});
});

describe('getRepoRoot', () => {
  it("gives the repo's top folder, from the top or from inside it", async () => {
    const folder = repo('app');
    mkdirSync(join(folder, 'src', 'lib'), {recursive: true});

    expect(await git.getRepoRoot(folder)).toBe(folder);
    expect(await git.getRepoRoot(join(folder, 'src', 'lib'))).toBe(folder);
  });

  it('gives null for a folder in no repo, or one that does not exist', async () => {
    expect(await git.getRepoRoot(dir)).toBeNull();
    expect(await git.getRepoRoot(join(dir, 'missing'))).toBeNull();
  });
});

describe('listBranches', () => {
  it("lists the repo's local branches by name", async () => {
    const folder = repo('app', ['dev', 'feat/0001-login']);

    expect(await git.listBranches(folder)).toEqual([
      'dev',
      'feat/0001-login',
      'main',
    ]);
  });
});

describe('createRepo', () => {
  it('creates the folder as a new repo on the given branch', async () => {
    const folder = join(dir, 'new', 'app');

    expect(await git.createRepo(folder, 'dev')).toBe(folder);

    expect(await git.getRepoRoot(folder)).toBe(folder);
    run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
    expect(await git.listBranches(folder)).toEqual(['dev']);
  });
});
