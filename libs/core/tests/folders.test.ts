import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {basename, dirname, join, resolve} from 'node:path';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  BIG_FILE_BYTES,
  NoWorktreeError,
  OwnWorkItemError,
  TaskNotFoundError,
  WorkItemNotFoundError,
  WorktreeRootInProjectError,
  type TaskState,
} from '../src/index';
import {git, makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let repo: TestRepo;
let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;

/** The project's src/app.ts: twelve lines, with the ones given changed. */
function app(changed: Record<number, string> = {}): string {
  return Array.from(
    {length: 12},
    (_, at) => `${changed[at + 1] ?? `line ${at + 1}`}\n`,
  ).join('');
}

const ok = {ok: true, conflicts: [], message: null};

/** Writes a file, making its folders. */
function write(folder: string, path: string, text: string | Buffer) {
  const file = join(folder, path);
  mkdirSync(dirname(file), {recursive: true});
  writeFileSync(file, text);
}

const read = (folder: string, path: string) =>
  readFileSync(join(folder, path), 'utf8');

const has = (folder: string, path: string) => existsSync(join(folder, path));

/** The files a diff is about, in order. */
const filesIn = (patch: string) =>
  [...patch.matchAll(/^diff --git a\/(\S+) b\//gm)].map(m => m[1]);

/** What git says is changed in the folder, a line each. */
const status = (folder: string) =>
  git(folder, 'status', '--porcelain', '--untracked-files=all')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line !== '');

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

beforeEach(async () => {
  repo = makeRepo('tukod-folders-');
  write(repo.repo, '.gitignore', '.env\n.env.*\nnode_modules/\n');
  write(repo.repo, 'src/app.ts', app());
  // A media file: too big for a work item's folder.
  write(repo.repo, 'media/video.bin', Buffer.alloc(BIG_FILE_BYTES + 1, 7));
  git(repo.repo, 'add', '--all');
  git(repo.repo, 'commit', '--quiet', '-m', 'app');
  write(repo.repo, '.env', 'KEY=1\n');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: repo.worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'app',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
  await services.workflowService.seedDefaultWorkflow();
});

afterEach(async () => {
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

/** TUK-1 with work items of these titles, and its combined folder. */
async function taskWith(...titles: string[]) {
  const task = await services.taskService.createTask(projectId, {
    type: 'feat',
    title: 'Sessions',
  });
  const items = [];
  for (const title of titles) {
    items.push(await services.workItemService.addWorkItem(task.id, {title}));
  }
  return {task, combined: task.worktreePath as string, items};
}

/** The folder of the work item, as tukod keeps it. */
async function folderOf(task: TaskState, number: number): Promise<string> {
  const item = await services.workItemService.getWorkItem(task.id, number);
  return item.worktreePath as string;
}

describe('where folders go', () => {
  it("puts a new task's folders in the folder Settings has, while a task made before keeps its work items beside it", async () => {
    const {appSettingsService, taskService, workItemService} = services;
    const {task: first} = await taskWith();
    const elsewhere = join(repo.dir, 'elsewhere');

    await appSettingsService.setWorktreeRoot(elsewhere);
    const w1 = await workItemService.addWorkItem(first.id, {title: 'Schema'});
    const second = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Search',
    });

    const before = join(repo.worktreeRoot, 'TUK', 'TUK-1');
    expect(first.worktreePath).toBe(join(before, 'combined'));
    expect(w1.worktreePath).toBe(join(before, 'W1'));
    expect(read(w1.worktreePath as string, 'src/app.ts')).toBe(app());
    const combined = join(elsewhere, 'TUK', 'TUK-2', 'combined');
    expect(second.worktreePath).toBe(combined);
    expect(read(combined, 'src/app.ts')).toBe(app());
  });

  it("refuses a folder inside a project, and new tasks' folders stay where they were", async () => {
    const {appSettingsService, taskService} = services;
    const inside = join(repo.repo, 'worktrees');

    await expect(
      appSettingsService.setWorktreeRoot(inside),
    ).rejects.toStrictEqual(new WorktreeRootInProjectError(inside));
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Search',
    });

    expect(task.worktreePath).toBe(
      join(repo.worktreeRoot, 'TUK', 'TUK-1', 'combined'),
    );
    expect(existsSync(inside)).toBe(false);
  });
});

describe("a work item's folder", () => {
  it('is made from the combined folder as it is then, uncommitted work and all, on no branch, with big files left out', async () => {
    const {workItemService, worktreeService} = services;
    const {task, combined} = await taskWith();
    write(combined, 'README.md', '# app\nby hand\n');
    write(combined, 'draft.txt', 'not committed\n');

    const w1 = await workItemService.addWorkItem(task.id, {title: 'Schema'});

    const folder = join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W1');
    expect(w1.worktreePath).toBe(folder);
    expect(await folderOf(task, 1)).toBe(folder);
    expect(read(folder, 'README.md')).toBe('# app\nby hand\n');
    expect(read(folder, 'draft.txt')).toBe('not committed\n');
    expect(read(folder, 'src/app.ts')).toBe(app());
    expect(git(folder, 'branch', '--show-current')).toBe('');
    // Code only: the media file stays in the combined folder alone, and so
    // do the .env files.
    expect(has(folder, 'media/video.bin')).toBe(false);
    expect(has(combined, 'media/video.bin')).toBe(true);
    expect(has(folder, '.env')).toBe(false);
    expect(read(combined, '.env')).toBe('KEY=1\n');
    // It starts with no changes of its own, and the combined folder keeps
    // its work as it was.
    expect(await worktreeService.itemDiff(w1.id)).toMatchObject({
      patch: '',
      live: true,
      base: {branch: null},
      binaries: [],
    });
    expect(status(folder)).toEqual([]);
    expect(status(combined)).toEqual(['M README.md', '?? draft.txt']);

    // One made later starts from the combined folder as it is then.
    write(combined, 'later.txt', 'later\n');
    const w2 = await workItemService.addWorkItem(task.id, {title: 'Service'});
    expect(w2.worktreePath).toBe(join(repo.worktreeRoot, 'TUK', 'TUK-1', 'W2'));
    expect(read(w2.worktreePath as string, 'later.txt')).toBe('later\n');
    expect(has(folder, 'later.txt')).toBe(false);
    expect(worktrees()).toEqual(['app', 'combined', 'W1', 'W2']);
  });

  it("sends its change to the combined folder, each send replacing the version it sent before, and leaves the others' there", async () => {
    const {worktreeService} = services;
    const {combined, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    const one = w1.worktreePath as string;
    const two = w2.worktreePath as string;
    write(one, 'src/app.ts', app({1: 'line 1 by W1'}));
    write(one, 'w1.txt', 'first\n');
    write(two, 'src/app.ts', app({12: 'line 12 by W2'}));

    expect(await worktreeService.sendToCombined(w1.id)).toEqual(ok);
    expect(await worktreeService.sendToCombined(w2.id)).toEqual(ok);
    expect(read(combined, 'src/app.ts')).toBe(
      app({1: 'line 1 by W1', 12: 'line 12 by W2'}),
    );
    expect(read(combined, 'w1.txt')).toBe('first\n');

    // Its next version: the line changed again, one file gone, another new.
    write(one, 'src/app.ts', app({1: 'line 1 by W1, again'}));
    rmSync(join(one, 'w1.txt'));
    write(one, 'w1b.txt', 'second\n');
    expect(await worktreeService.sendToCombined(w1.id)).toEqual(ok);

    expect(read(combined, 'src/app.ts')).toBe(
      app({1: 'line 1 by W1, again', 12: 'line 12 by W2'}),
    );
    expect(has(combined, 'w1.txt')).toBe(false);
    expect(read(combined, 'w1b.txt')).toBe('second\n');
    // Its own folder is as it left it.
    expect(read(one, 'src/app.ts')).toBe(app({1: 'line 1 by W1, again'}));

    // Sending again with nothing new changes nothing.
    expect(await worktreeService.sendToCombined(w1.id)).toEqual(ok);
    expect(status(combined)).toEqual(['M src/app.ts', '?? w1b.txt']);
  });

  it('leaves the combined folder as it was when its change clashes, and names the files', async () => {
    const {worktreeService} = services;
    const {combined, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    const two = w2.worktreePath as string;
    write(w1.worktreePath as string, 'README.md', '# app by W1\n');
    write(two, 'README.md', '# app by W2\n');
    write(two, 'w2.txt', 'mine\n');
    write(two, 'src/app.ts', app({6: 'line 6 by W2'}));
    await worktreeService.sendToCombined(w1.id);
    const before = status(combined);

    const sent = await worktreeService.sendToCombined(w2.id);

    expect(sent).toMatchObject({ok: false, conflicts: ['README.md']});
    expect(read(combined, 'README.md')).toBe('# app by W1\n');
    expect(read(combined, 'src/app.ts')).toBe(app());
    expect(has(combined, 'w2.txt')).toBe(false);
    expect(status(combined)).toEqual(before);

    // Its agent takes the other's work in, settles the clash in its own
    // folder, and sends again.
    const updated = await worktreeService.updateFromCombined(w2.id);
    expect(updated).toMatchObject({ok: false, conflicts: ['README.md']});
    const marked = read(two, 'README.md');
    for (const part of ['<<<<<<<', '# app by W1', '# app by W2', '>>>>>>>']) {
      expect(marked).toContain(part);
    }
    write(two, 'README.md', '# app by W1 and W2\n');
    expect(await worktreeService.sendToCombined(w2.id)).toEqual(ok);
    expect(read(combined, 'README.md')).toBe('# app by W1 and W2\n');
    expect(read(combined, 'w2.txt')).toBe('mine\n');
    expect(read(combined, 'src/app.ts')).toBe(app({6: 'line 6 by W2'}));
  });

  it('is brought up to date with the combined folder, keeping its unsent changes on top, and its diff stays its own', async () => {
    const {worktreeService} = services;
    const {task, combined, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    const one = w1.worktreePath as string;
    const two = w2.worktreePath as string;
    write(two, 'b.txt', 'v1\n');
    await worktreeService.sendToCombined(w2.id);
    write(one, 'a.txt', 'from W1\n');
    write(one, 'src/app.ts', app({1: 'line 1 by W1'}));
    await worktreeService.sendToCombined(w1.id);
    // W2 goes on, and doesn't send.
    write(two, 'b.txt', 'v2\n');
    write(two, 'c.txt', 'new\n');

    expect(await worktreeService.updateFromCombined(w2.id)).toEqual(ok);

    expect(read(two, 'a.txt')).toBe('from W1\n');
    expect(read(two, 'src/app.ts')).toBe(app({1: 'line 1 by W1'}));
    expect(read(two, 'b.txt')).toBe('v2\n');
    expect(read(two, 'c.txt')).toBe('new\n');
    const diff = await worktreeService.itemDiff(w2.id);
    expect(filesIn(diff.patch)).toEqual(['b.txt', 'c.txt']);
    expect(diff.patch).toContain('+v2');
    expect(diff.patch).not.toContain('from W1');
    expect(await worktreeService.itemFiles(w2.id)).toEqual(['b.txt', 'c.txt']);
    expect((await worktreeService.leftovers(task.id)).unsent).toEqual([
      {number: 2, files: ['b.txt', 'c.txt']},
    ]);

    // What it sends next is its own changes only.
    expect(await worktreeService.sendToCombined(w2.id)).toEqual(ok);
    expect(read(combined, 'b.txt')).toBe('v2\n');
    expect(read(combined, 'c.txt')).toBe('new\n');
    expect(read(combined, 'a.txt')).toBe('from W1\n');
    expect(read(combined, 'src/app.ts')).toBe(app({1: 'line 1 by W1'}));
    expect(filesIn((await worktreeService.itemDiff(w1.id)).patch)).toEqual([
      'a.txt',
      'src/app.ts',
    ]);
    expect((await worktreeService.leftovers(task.id)).unsent).toEqual([]);
  });

  it("brings in another work item's changes straight from its folder, keeping its own, and they stay the other's", async () => {
    const {worktreeService} = services;
    const {task, combined, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    const one = w1.worktreePath as string;
    const two = w2.worktreePath as string;
    // W1 never sends; W2 has its own change, sent, and then another.
    write(one, 'a.txt', 'from W1\n');
    write(one, 'src/app.ts', app({1: 'line 1 by W1'}));
    write(two, 'c.txt', 'by W2\n');
    expect(await worktreeService.sendToCombined(w2.id)).toEqual(ok);

    expect(await worktreeService.updateFromWorkItem(w2.id, 1)).toEqual({
      ...ok,
      files: ['a.txt', 'src/app.ts'],
    });

    expect(read(two, 'a.txt')).toBe('from W1\n');
    expect(read(two, 'src/app.ts')).toBe(app({1: 'line 1 by W1'}));
    expect(read(two, 'c.txt')).toBe('by W2\n');
    write(two, 'd.txt', 'more by W2\n');
    // W1's folder is as it was.
    expect(status(one)).toEqual(['M src/app.ts', '?? a.txt']);
    expect(filesIn((await worktreeService.itemDiff(w2.id)).patch)).toEqual([
      'c.txt',
      'd.txt',
    ]);
    expect(await worktreeService.sendToCombined(w2.id)).toEqual(ok);
    expect(read(combined, 'c.txt')).toBe('by W2\n');
    expect(read(combined, 'd.txt')).toBe('more by W2\n');
    expect(has(combined, 'a.txt')).toBe(false);
    expect(read(combined, 'src/app.ts')).toBe(app());
    // W1's changes reach the combined folder when W1 sends them.
    expect(await worktreeService.sendToCombined(w1.id)).toEqual(ok);
    expect(read(combined, 'a.txt')).toBe('from W1\n');
    expect((await worktreeService.leftovers(task.id)).unsent).toEqual([]);
  });

  it("marks where another work item's changes clash with its own, and has nothing to bring from one that changed nothing", async () => {
    const {worktreeService} = services;
    const {items} = await taskWith('Schema', 'Service', 'Docs');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    write(w1.worktreePath as string, 'src/app.ts', app({1: 'line 1 by W1'}));
    write(w2.worktreePath as string, 'src/app.ts', app({1: 'line 1 by W2'}));

    const result = await worktreeService.updateFromWorkItem(w2.id, 1);

    expect(result).toMatchObject({
      ok: false,
      conflicts: ['src/app.ts'],
      files: ['src/app.ts'],
    });
    const two = read(w2.worktreePath as string, 'src/app.ts');
    expect(two).toContain('<<<<<<<');
    expect(two).toContain('line 1 by W1');
    expect(two).toContain('line 1 by W2');
    expect(await worktreeService.updateFromWorkItem(w2.id, 3)).toEqual({
      ...ok,
      files: [],
    });
    await expect(
      worktreeService.updateFromWorkItem(w2.id, 2),
    ).rejects.toStrictEqual(new OwnWorkItemError(2));
    await expect(
      worktreeService.updateFromWorkItem(w2.id, 9),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
  });

  it('gives its diff from its own snapshots: only its changes, while another work item changes other files at the same time, and still once the folders are gone', async () => {
    const {worktreeService, taskService} = services;
    const {task, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    const one = w1.worktreePath as string;
    const two = w2.worktreePath as string;
    write(one, 'a.txt', 'from W1\n');
    write(two, 'b.txt', 'from W2\n');
    await Promise.all([
      worktreeService.sendToCombined(w1.id),
      worktreeService.sendToCombined(w2.id),
    ]);
    await worktreeService.updateFromCombined(w1.id);

    const [diff] = await Promise.all([
      worktreeService.itemDiff(w1.id),
      (async () => {
        write(two, 'b2.txt', 'more from W2\n');
        await worktreeService.sendToCombined(w2.id);
      })(),
    ]);

    expect(diff.live).toBe(true);
    expect(filesIn(diff.patch)).toEqual(['a.txt']);
    expect(diff.patch).toContain('+from W1');
    expect(filesIn((await worktreeService.itemDiff(w2.id)).patch)).toEqual([
      'b.txt',
      'b2.txt',
    ]);
    const all = await worktreeService.taskDiff(task.id);
    expect(filesIn(all.patch)).toEqual(['a.txt', 'b.txt', 'b2.txt']);

    // Approved, its folders go, and their diffs still show them as they
    // last were, with what changed outside any turn too.
    write(one, 'late.txt', 'after the last look\n');
    write(task.worktreePath as string, 'built.txt', 'built\n');
    await taskService.approveTask(task.id, {anyway: true});
    const kept = await worktreeService.itemDiff(w1.id);
    expect(kept.live).toBe(false);
    expect(filesIn(kept.patch)).toEqual(['a.txt', 'late.txt']);
    expect(kept.patch).toContain('+after the last look');
    const keptAll = await worktreeService.taskDiff(task.id);
    expect(keptAll.live).toBe(false);
    expect(filesIn(keptAll.patch)).toEqual([
      'a.txt',
      'b.txt',
      'b2.txt',
      'built.txt',
    ]);
    expect(filesIn((await worktreeService.itemDiff(w2.id)).patch)).toEqual([
      'b.txt',
      'b2.txt',
    ]);
    await expect(worktreeService.itemDiff('nope')).rejects.toThrow(
      'The work item is gone.',
    );
    await expect(worktreeService.taskDiff('nope')).rejects.toStrictEqual(
      new TaskNotFoundError('nope'),
    );
  });

  it('goes with its work item, which takes what it sent back out of the combined folder, and its refs go too', async () => {
    const {worktreeService, workItemService} = services;
    const {task, combined, items} = await taskWith('Schema', 'Service');
    const [w1, w2] = items as [(typeof items)[0], (typeof items)[0]];
    write(w1.worktreePath as string, 'a.txt', 'from W1\n');
    write(w1.worktreePath as string, 'README.md', '# app by W1\n');
    write(w2.worktreePath as string, 'b.txt', 'from W2\n');
    await worktreeService.sendToCombined(w1.id);
    await worktreeService.sendToCombined(w2.id);

    await workItemService.removeWorkItem(task.id, 1);

    expect(has(combined, 'a.txt')).toBe(false);
    expect(read(combined, 'README.md')).toBe('# app\n');
    expect(read(combined, 'b.txt')).toBe('from W2\n');
    expect(status(combined)).toEqual(['?? b.txt']);
    expect(existsSync(w1.worktreePath as string)).toBe(false);
    expect(worktrees()).toEqual(['app', 'combined', 'W2']);
    expect(refsUnder('refs/tukod/TUK-1/W1/')).toEqual([]);
    expect(refsUnder('refs/tukod/TUK-1/W2/')).toEqual(['base', 'now', 'sent']);
    expect(
      (await workItemService.listWorkItems(task.id)).map(i => i.number),
    ).toEqual([2]);
  });
});

describe("a task's combined folder", () => {
  it('runs commands one at a time, in the order they were asked for, with its .env files copied in afresh', async () => {
    const {worktreeService, taskService} = services;
    const {task, combined} = await taskWith('Schema');
    const tick = join(repo.dir, 'tick.js');
    writeFileSync(
      tick,
      [
        "const fs = require('fs');",
        'const n = process.argv[2];',
        "fs.appendFileSync('run.log', `start ${n}\\n`);",
        "setTimeout(() => { fs.appendFileSync('run.log', `end ${n}\\n`); console.log(process.cwd()); }, 400);",
      ].join('\n'),
    );

    const first = worktreeService.runInCombined(task.id, `node "${tick}" 1`);
    await vi.waitFor(() => expect(has(combined, 'run.log')).toBe(true));
    const second = worktreeService.runInCombined(task.id, `node "${tick}" 2`);
    const [one, two] = await Promise.all([first, second]);

    expect(read(combined, 'run.log')).toBe('start 1\nend 1\nstart 2\nend 2\n');
    expect([one.exitCode, two.exitCode]).toEqual([0, 0]);
    expect(resolve(one.output.trim())).toBe(resolve(combined));

    write(repo.repo, '.env', 'KEY=2\n');
    const env = await worktreeService.runInCombined(
      task.id,
      `node -e "process.stdout.write(require('fs').readFileSync('.env', 'utf8'))"`,
    );
    expect(env).toEqual({exitCode: 0, output: 'KEY=2\n', timedOut: false});
    expect(
      await worktreeService.runInCombined(task.id, 'node -e "process.exit(3)"'),
    ).toEqual({exitCode: 3, output: '', timedOut: false});

    await taskService.approveTask(task.id, {anyway: true});
    await expect(
      worktreeService.runInCombined(task.id, 'node -e "0"'),
    ).rejects.toStrictEqual(new NoWorktreeError('TUK-1'));
    await expect(
      worktreeService.runInCombined('nope', 'node -e "0"'),
    ).rejects.toStrictEqual(new TaskNotFoundError('nope'));
  });
});
