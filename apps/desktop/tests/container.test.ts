import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {FakeAgent} from '@tukod/infra-agent/testing';
import type {AwilixContainer} from 'awilix';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {appRouter} from '../src/api/routers/api.router';
import {createAppContainer, type Cradle} from '../src/main/container';

const silent = {info: () => {}, error: () => {}};
const windowControls = {minimize() {}, toggleMaximize() {}, close() {}};
let agent: FakeAgent;
const agentStarter = {
  agentId: 'fake',
  start: () => Promise.resolve(agent),
};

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
  agent = new FakeAgent();
});

afterEach(async () => {
  await container?.dispose();
  rmSync(dir, {recursive: true, force: true});
});

describe('the app container', () => {
  it('serves every API call from its cradle', async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve('W:\\work\\app')},
      windowControls,
      logger: silent,
      agentStarter,
    });
    const api = appRouter.createCaller(container.cradle);
    const folder = repo('linkhq');

    const project = await api.projects.addProject({folder, baseBranch: 'dev'});
    const task = await api.tasks.createTask({
      type: 'feat',
      projectId: project.id,
      title: 'Sessions',
    });
    await api.tasks.questions.askQuestion({taskId: task.id, text: 'Why?'});
    await api.tasks.milestones.addMilestone({taskId: task.id, title: 'M'});
    await api.tasks.goals.addGoal({taskId: task.id, text: 'G'});
    await api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'W',
      milestone: 1,
      goals: [1],
    });

    expect(await api.projects.listProjects()).toEqual([project]);
    expect(await api.tasks.listTasks({projectId: project.id})).toMatchObject([
      {title: 'Sessions', status: 'planning'},
    ]);
    // The Default workflow is saved, and the task's board is a copy of it.
    expect((await api.workflows.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
    ]);
    expect(
      (await api.tasks.board.getBoard({taskId: task.id}))?.columns.map(
        c => c.name,
      ),
    ).toEqual(['Todo', 'In progress', 'Review', 'Done']);
    expect(await api.dialogs.pickFolder()).toBe('W:\\work\\app');
  });

  it("gives the board its work items' test counts, and tells its watchers when a test case changes", async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      windowControls,
      logger: silent,
      agentStarter,
    });
    const api = appRouter.createCaller(container.cradle);
    const project = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const {id: taskId} = await api.tasks.createTask({
      type: 'feat',
      projectId: project.id,
      title: 'Sessions',
    });
    await api.tasks.workItems.addWorkItem({taskId, title: 'Schema'});
    const heard: Array<Array<[number, number]>> = [];
    const stream = await api.tasks.board.watchBoard({taskId});
    const reading = (async () => {
      for await (const items of stream) {
        heard.push(items.map(i => [i.tests.passed, i.tests.total]));
        // Stopping reading ends the subscription, as the UI does.
        if (items[0]?.tests.total === 2) break;
      }
    })();

    await vi.waitFor(() => expect(heard).toEqual([[[0, 0]]]));
    await api.tasks.testCases.addTestCase({taskId, number: 1, text: 'Saving'});
    await vi.waitFor(() => expect(heard.at(-1)).toEqual([[0, 1]]));
    await api.tasks.testCases.addTestCase({taskId, number: 1, text: 'Moving'});
    await reading;

    expect(await api.tasks.board.listWorkItems({taskId})).toMatchObject([
      {number: 1, tests: {passed: 0, total: 2}, failure: null, sessions: []},
    ]);
  });

  it('hands every call the same services', async () => {
    container = await createAppContainer({
      databasePath: ':memory:',
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      windowControls,
      logger: silent,
      agentStarter,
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
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      windowControls,
      logger: silent,
      agentStarter,
    });
    const api = appRouter.createCaller(container.cradle);
    await api.projects.listProjects();

    await container.dispose();

    await expect(api.projects.listProjects()).rejects.toBeInstanceOf(Error);
    container = null;
  });

  it('moves the work items that were waiting to move when the app last stopped', async () => {
    const options = {
      databasePath: join(dir, 'tukod.db'),
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      windowControls,
      logger: silent,
      agentStarter,
    };
    container = await createAppContainer(options);
    const api = appRouter.createCaller(container.cradle);
    const project = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const task = await api.tasks.createTask({
      type: 'feat',
      projectId: project.id,
      title: 'Sessions',
    });
    await api.tasks.workItems.addWorkItem({taskId: task.id, title: 'Schema'});
    await api.tasks.board.startWorkItems({taskId: task.id, numbers: [1]});
    const board = await api.tasks.board.getBoard({taskId: task.id});
    const finish = board?.transitions.find(t => t.name === 'Finish');
    const [item] = await api.tasks.board.listWorkItems({taskId: task.id});
    // Its agent said it was done, and the app stopped before its turn ended.
    await container.cradle.workItemRepository.updateWorkItem(
      item?.id as string,
      {pendingTransitionId: finish?.id as string},
    );
    await container.dispose();

    container = await createAppContainer(options);

    const review = board?.columns.find(c => c.name === 'Review');
    const [moved] = await appRouter
      .createCaller(container.cradle)
      .tasks.board.listWorkItems({taskId: task.id});
    expect(moved).toMatchObject({
      columnId: review?.id,
      pendingTransitionId: null,
    });
    expect(moved?.sessions.map(s => s.columnId)).toEqual([null, review?.id]);
  });

  it('closes the agent program when disposed, and keeps one host for every call', async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      worktreeRoot: join(dir, 'worktrees'),
      folderPicker: {pickFolder: () => Promise.resolve(null)},
      windowControls,
      logger: silent,
      agentStarter,
    });
    expect(container.cradle.agentHost).toBe(container.cradle.agentHost);
    const api = appRouter.createCaller(container.cradle);
    const project = await api.projects.addProject({
      folder: repo('linkhq'),
      baseBranch: 'dev',
    });
    const session = await api.sessions.getProjectSession({
      projectId: project.id,
    });
    await api.sessions.sendMessage({sessionId: session.id, text: 'hello'});

    await container.dispose();
    container = null;

    expect(agent.closed).toBe(true);
  });
});
