import {join} from 'node:path';
import type {AgentTool} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {RunningSession} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let repo: TestRepo;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  repo = makeRepo('tukod-running-');
  agent = new FakeAgent();
  services = servicesFor(db, {agent, worktreeRoot: repo.worktreeRoot});
});

afterEach(async () => {
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

const project = (name: string, key: string) =>
  db.projects.createProject({
    name,
    key,
    path: join('W:', 'work', name),
    baseBranch: 'dev',
  });

describe('running sessions', () => {
  it("lists every project's chats while they work or wait on you, newest first, until they stop", async () => {
    const {sessionService, runningSessionService} = services;
    const tukod = await project('tukod', 'TUK');
    const linkhq = await project('linkhq', 'LHQ');
    const one = await sessionService.getProjectSession(tukod.id);
    const two = await sessionService.getProjectSession(linkhq.id);
    const heard: RunningSession[][] = [];
    runningSessionService.watchRunning(list => heard.push(list));

    const working = sessionService.send(one.id, 'wait');
    const asking = sessionService.send(two.id, 'ask edit');
    await vi.waitFor(async () =>
      expect(await runningSessionService.listRunning()).toEqual([
        {
          sessionId: two.id,
          status: 'waiting',
          project: {id: linkhq.id, key: 'LHQ', name: 'linkhq'},
          task: null,
          agent: null,
          workItem: null,
        },
        {
          sessionId: one.id,
          status: 'working',
          project: {id: tukod.id, key: 'TUK', name: 'tukod'},
          task: null,
          agent: null,
          workItem: null,
        },
      ]),
    );

    await vi.waitFor(() =>
      expect(heard.at(-1)?.map(s => s.status)).toEqual(['waiting', 'working']),
    );

    await sessionService.stopAll();
    expect(await Promise.all([working, asking])).toEqual([
      'cancelled',
      'cancelled',
    ]);

    await vi.waitFor(async () =>
      expect(await runningSessionService.listRunning()).toEqual([]),
    );
    await vi.waitFor(() => expect(heard.at(-1)).toEqual([]));
    expect(heard[0]).toEqual([]);
  });

  it('names the task, the agent and the work item it has on, as it turns one off and the next on', async () => {
    const {
      workflowService,
      projectService,
      taskService,
      workItemService,
      boardService,
      runningSessionService,
      graphRunner,
    } = services;
    await workflowService.seedWorkflows();
    const {id} = await projectService.addProject({
      folder: repo.repo,
      name: 'app',
      key: 'APP',
      baseBranch: 'dev',
    });
    const task = await taskService.createTask(id, {
      type: 'feat',
      title: 'Sessions',
    });
    await workItemService.addWorkItem(task.id, {title: 'Table'});
    await workItemService.addWorkItem(task.id, {title: 'Login'});
    const running: RunningSession[][] = [];
    const look = async () => {
      running.push(await runningSessionService.listRunning());
    };
    agent.work = async (_text, {tools = []}) => {
      const use = (name: string, input: Record<string, unknown>) => {
        const tool = tools.find(t => t.name === name) as AgentTool;
        return tool.run(tool.input.parse(input));
      };
      await look();
      for (const number of [1, 2]) {
        await use('start_work_item', {number});
        await look();
        await use('finish_work_item', {outcome: 'Done.'});
      }
      await look();
    };

    await boardService.moveTask(task.id, 'In progress');
    await vi.waitFor(() => expect(running).toHaveLength(4), {timeout: 40_000});
    await graphRunner.settle();

    const sessions = await services.sessionService.listTaskSessions(task.id);
    const working = {
      sessionId: sessions.find(s => s.agentId !== null)?.id,
      status: 'working',
      project: {id, key: 'APP', name: 'app'},
      task: {id: task.id, key: 'APP-1'},
      agent: 'Build',
    };
    expect(running).toEqual([
      [{...working, workItem: null}],
      [{...working, workItem: 1}],
      [{...working, workItem: 2}],
      [{...working, workItem: null}],
    ]);
    expect(await runningSessionService.listRunning()).toEqual([]);
  });
});
