import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let repo: TestRepo;
let services: ReturnType<typeof servicesFor>;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  repo = makeRepo('tukod-search-');
  services = servicesFor(db, {
    agent: new FakeAgent(),
    worktreeRoot: repo.worktreeRoot,
  });
  await services.workflowService.seedWorkflows();
});

afterEach(async () => {
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

describe('search', () => {
  it('finds a task and what is in it as it is written, answered and removed, and what was said', async () => {
    const {
      projectService,
      taskService,
      questionService,
      sessionService,
      searchService,
    } = services;
    const {id: projectId} = await projectService.addProject({
      folder: repo.repo,
      name: 'app',
      key: 'APP',
      baseBranch: 'dev',
    });
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Zebra crossing',
    });
    const {number} = await questionService.askQuestion(task.id, {
      text: 'How wide is a zebra?',
      options: [{label: 'Two meters'}, {label: 'Three meters'}],
    });
    const chat = await sessionService.getProjectSession(projectId);
    await sessionService.send(chat.id, 'Do zebras cross alone?');

    const found = async (words: string) =>
      (await searchService.search(words, projectId)).map(
        ({kind, task: on, title, passage, status}) =>
          [kind, on?.key, title || passage, status] as const,
      );

    expect(await found('zebra')).toEqual([
      ['chat', undefined, 'Do zebras cross alone?', null],
      ['chat', undefined, 'You said: Do zebras cross alone?', null],
      ['question', 'APP-1', 'How wide is a zebra?', 'open'],
      ['task', 'APP-1', 'Zebra crossing', null],
    ]);
    expect(await found('app-1')).toEqual([
      ['task', 'APP-1', 'Zebra crossing', null],
    ]);
    expect(
      (await searchService.listWaiting()).map(q => [q.task?.key, q.title]),
    ).toEqual([['APP-1', 'How wide is a zebra?']]);

    await questionService.answerQuestion(task.id, number, {options: [1]});
    await taskService.updateTask(task.id, {title: 'Horse crossing'});

    expect(await found('zebra')).toEqual([
      ['chat', undefined, 'Do zebras cross alone?', null],
      ['chat', undefined, 'You said: Do zebras cross alone?', null],
      ['question', 'APP-1', 'How wide is a zebra?', 'answered'],
    ]);
    expect(await searchService.listWaiting()).toEqual([]);
  });
});
