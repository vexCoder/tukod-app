import {join} from 'node:path';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {RunningSession} from '../src/index';
import {servicesFor} from './services';

let db: Database;
let agent: FakeAgent;
let services: ReturnType<typeof servicesFor>;

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  services = servicesFor(db, {agent});
});

afterEach(async () => {
  services.stopListening();
  await services.agentHost.close();
  await db.close();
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
});
