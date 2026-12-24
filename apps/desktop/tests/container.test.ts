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
const fileShower = {showInFolder() {}};
let agent: FakeAgent;
const agentStarter = {
  agentId: 'fake',
  start: () => Promise.resolve(agent),
};
const agentCatalog = {list: () => [{id: 'fake', name: 'Fake'}]};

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
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve('W:\\work\\app'),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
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
    // The ready-made workflows are saved, and the project runs on the first.
    expect((await api.workflows.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
    ]);
    expect(
      (await api.tasks.board.getBoard({projectId: project.id}))?.columns.map(
        c => c.name,
      ),
    ).toEqual(['To do', 'In progress', 'Review', 'Done']);
    expect(await api.dialogs.pickFolder()).toBe('W:\\work\\app');
  });

  it("gives the board its tasks' test counts, and tells its watchers when a test case changes", async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve(null),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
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
    const {id: projectId} = project;
    const heard: Array<Array<[number, number]>> = [];
    const stream = await api.tasks.board.watchBoard({projectId});
    const reading = (async () => {
      for await (const tasks of stream) {
        heard.push(tasks.map(t => [t.tests.passed, t.tests.total]));
        // Stopping reading ends the subscription, as the UI does.
        if (tasks[0]?.tests.total === 2) break;
      }
    })();

    await vi.waitFor(() => expect(heard).toEqual([[[0, 0]]]));
    await api.tasks.testCases.addTestCase({taskId, number: 1, text: 'Saving'});
    await vi.waitFor(() => expect(heard.at(-1)).toEqual([[0, 1]]));
    await api.tasks.testCases.addTestCase({taskId, number: 1, text: 'Moving'});
    await reading;

    expect(await api.tasks.board.listTasks({projectId})).toMatchObject([
      {
        key: 'LIN-1',
        tests: {passed: 0, total: 2},
        attention: null,
        sessions: [],
      },
    ]);
  });

  it('hands every call the same services', async () => {
    container = await createAppContainer({
      databasePath: ':memory:',
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve(null),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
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
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve(null),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
    });
    const api = appRouter.createCaller(container.cradle);
    await api.projects.listProjects();

    await container.dispose();

    await expect(api.projects.listProjects()).rejects.toBeInstanceOf(Error);
    container = null;
  });

  it("starts the workflows listening, so a named agent's turns that end move its task on", async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve(null),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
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
    // It does W1: turns it on, then off as done.
    agent.work = async (text, {tools = []}) => {
      if (!text.startsWith('Do the work items')) return;
      const use = (name: string, input: Record<string, unknown>) => {
        const tool = tools.find(t => t.name === name);
        return tool?.run(tool.input.parse(input));
      };
      await use('start_work_item', {number: 1});
      await use('finish_work_item', {outcome: 'Did it.'});
    };

    await api.tasks.board.moveTask({taskId, to: 'In progress'});

    const board = await api.tasks.board.getBoard({projectId: project.id});
    const review = board?.columns.find(c => c.name === 'Review')?.id;
    await vi.waitFor(
      async () =>
        expect(
          await api.tasks.board.listTasks({projectId: project.id}),
        ).toMatchObject([
          {
            columnId: review,
            workItems: [{number: 1, status: 'done'}],
            sessions: [{status: 'idle'}],
          },
        ]),
      {timeout: 15_000},
    );
  }, 30_000);

  it('closes the agent program when disposed, and keeps one host for every call', async () => {
    container = await createAppContainer({
      databasePath: join(dir, 'tukod.db'),
      appVersion: '0.1.0',
      worktreeRoot: join(dir, 'worktrees'),
      homeDir: dir,
      sentFileRoot: join(dir, 'sent-files'),
      scratchRoot: join(dir, 'scratch'),
      fileShower,
      folderPicker: {
        pickFolder: () => Promise.resolve(null),
        pickFile: () => Promise.resolve(null),
      },
      windowControls,
      logger: silent,
      agentStarter,
      agentCatalog,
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
