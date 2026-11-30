import type {
  ProjectRecord,
  ProjectRepository,
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {SAMPLE_CONTEXT} from '@tukod/infra-agent/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AgentHost} from './agent-host';
import {LiveSession, type StatusUpdate} from './live-session';
import {
  NotAChatError,
  PermissionRequestNotFoundError,
  SessionNotFoundError,
} from './session.errors';
import {type SessionScopes, SessionService} from './session.service';

const now = new Date(Date.UTC(2026, 10, 28, 10, 0));

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: 'W:\\work\\tukod',
  folders: [],
  baseBranch: 'dev',
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

const session = (
  id = 's1',
  workItemId: string | null = null,
  columnId: string | null = null,
): SessionRecord => ({
  id,
  projectId: 'p1',
  workItemId,
  columnId,
  agent: 'fake',
  agentSessionId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

/** A live session as SessionService sees it: what it is doing, and its calls. */
function liveMock(status: StatusUpdate = {status: 'idle', queued: []}) {
  return {
    status,
    send: vi.fn<LiveSession['send']>().mockResolvedValue('end_turn'),
    stop: vi.fn<LiveSession['stop']>().mockResolvedValue(),
    answerPermission: vi.fn<LiveSession['answerPermission']>(),
    watch: vi.fn<LiveSession['watch']>().mockReturnValue(() => {}),
    log: vi.fn<LiveSession['log']>().mockImplementation((type, data) =>
      Promise.resolve({
        id: 'e1',
        sessionId: 's1',
        seq: 1,
        createdAt: now,
        type,
        data,
      }),
    ),
    afterTurn: vi.fn<LiveSession['afterTurn']>().mockResolvedValue(),
    close: vi.fn<LiveSession['close']>(),
    readContext: vi
      .fn<LiveSession['readContext']>()
      .mockResolvedValue(SAMPLE_CONTEXT),
  };
}

/**
 * Mocks that answer the way the real ones do. The host keeps `lives` by id,
 * and makes one with `create` the first time it is asked.
 */
function setup(stored: SessionRecord[] = [session()]) {
  const sessions = [...stored];
  const events: SessionEventRecord[] = [];
  const lives = new Map<string, ReturnType<typeof liveMock>>();
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(id === project.id ? project : null),
      ),
  };
  // Only LiveSession asks it, and these tests make none that run.
  const sessionScopes: SessionScopes = {
    sessionOptions: vi.fn<SessionScopes['sessionOptions']>(),
  };
  const sessionRepository = {
    createSession: vi
      .fn<SessionRepository['createSession']>()
      .mockImplementation(record => {
        // Like the real one, it stamps the session when it was made.
        const created = {
          id: `s-new-${sessions.length + 1}`,
          ...record,
          columnId: record.columnId ?? null,
          agentSessionId: null,
          createdAt: new Date(),
          updatedAt: new Date(),
        };
        sessions.push(created);
        return Promise.resolve(created);
      }),
    getSession: vi
      .fn<SessionRepository['getSession']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.find(s => s.id === id) ?? null),
      ),
    // Like the real one, a work item's sessions aren't the project's chats.
    listSessionsByProject: vi
      .fn<SessionRepository['listSessionsByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(
          sessions.filter(
            s => s.projectId === projectId && s.workItemId === null,
          ),
        ),
      ),
    listSessionsByWorkItem: vi
      .fn<SessionRepository['listSessionsByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(sessions.filter(s => s.workItemId === workItemId)),
      ),
    // Like the real one: gone, with its log; false if it wasn't there.
    deleteSession: vi
      .fn<SessionRepository['deleteSession']>()
      .mockImplementation(id => {
        const at = sessions.findIndex(s => s.id === id);
        if (at === -1) return Promise.resolve(false);
        sessions.splice(at, 1);
        return Promise.resolve(true);
      }),
  };
  const sessionEventRepository = {
    listEventsBySession: vi
      .fn<SessionEventRepository['listEventsBySession']>()
      .mockImplementation(sessionId =>
        Promise.resolve(events.filter(e => e.sessionId === sessionId)),
      ),
    // Like the real one: the last by its place in the log, of those types.
    getLatestEvent: vi
      .fn<SessionEventRepository['getLatestEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .sort((a, b) => a.seq - b.seq)
            .at(-1) ?? null,
        ),
      ),
    // Like the real one: the first by its place in the log, of those types.
    getFirstEvent: vi
      .fn<SessionEventRepository['getFirstEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .sort((a, b) => a.seq - b.seq)
            .at(0) ?? null,
        ),
      ),
  };
  type Live = ReturnType<typeof liveMock>;
  const agentHost = {
    agentId: 'fake',
    // No agent runs in these tests: a turn fails as it starts.
    run: vi.fn<() => never>(() => {
      throw new Error('No agent runs in these tests.');
    }),
    // Like the real host, it makes one the first time; a mock in place of
    // what `create` would make.
    liveSession: vi.fn<(id: string, create: () => LiveSession) => Live>(id => {
      const live = lives.get(id) ?? liveMock();
      lives.set(id, live);
      return live;
    }),
    findLiveSession: vi.fn<(id: string) => Live | undefined>(id =>
      lives.get(id),
    ),
    liveSessions: vi.fn<() => Live[]>(() => [...lives.values()]),
    // Like the real host: it closes the live state and forgets it.
    forget: vi.fn<(id: string) => void>(id => {
      lives.get(id)?.close();
      lives.delete(id);
    }),
  };
  // SessionService only uses these methods, so only those are mocked.
  const service = new SessionService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    sessionScopes,
    sessionRepository: sessionRepository as unknown as SessionRepository,
    sessionEventRepository:
      sessionEventRepository as unknown as SessionEventRepository,
    agentHost: agentHost as unknown as AgentHost<LiveSession>,
  });
  return {
    service,
    sessionRepository,
    sessionEventRepository,
    agentHost,
    lives,
    events,
  };
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getProjectSession', () => {
  it("gives back the project's latest chat, idle when nothing runs it", async () => {
    const {service, sessionRepository} = setup([session('s1'), session('s2')]);

    expect(await service.getProjectSession('p1')).toEqual({
      ...session('s2'),
      status: 'idle',
      queued: [],
      title: null,
    });
    expect(sessionRepository.createSession).not.toHaveBeenCalled();
  });

  it('makes one, with the agent the host runs, when the project has none', async () => {
    const {service, sessionRepository} = setup([]);

    expect(await service.getProjectSession('p1')).toMatchObject({
      id: 's-new-1',
      status: 'idle',
    });
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: 'p1',
      workItemId: null,
      agent: 'fake',
    });
  });

  it("isn't one of the project's work items' sessions", async () => {
    const {service, sessionRepository} = setup([session('s9', 'w1')]);

    expect(await service.getProjectSession('p1')).toMatchObject({
      id: 's-new-2',
      workItemId: null,
    });
    expect(sessionRepository.createSession).toHaveBeenCalledOnce();
  });

  it('refuses a project that does not exist, and makes nothing', async () => {
    const {service, sessionRepository} = setup([]);

    await expect(service.getProjectSession('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    expect(sessionRepository.createSession).not.toHaveBeenCalled();
  });
});

describe("the project's chats", () => {
  it("lists them oldest first, with what each is doing, leaving out work items' sessions", async () => {
    const {service, lives} = setup([
      session('s1'),
      session('s2', 'w1'),
      session('s3'),
    ]);
    lives.set('s3', liveMock({status: 'working', queued: []}));

    expect(
      (await service.listProjectSessions('p1')).map(s => [s.id, s.status]),
    ).toEqual([
      ['s1', 'idle'],
      ['s3', 'working'],
    ]);
  });

  it('makes a new chat each time, with the agent the host runs', async () => {
    const {service, sessionRepository} = setup();

    const made = await service.createProjectSession('p1');

    expect(made).toMatchObject({
      id: 's-new-2',
      workItemId: null,
      columnId: null,
      status: 'idle',
    });
    expect((await service.listProjectSessions('p1')).map(s => s.id)).toEqual([
      's1',
      's-new-2',
    ]);
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: 'p1',
      workItemId: null,
      agent: 'fake',
    });
  });

  it('refuses a project that does not exist, and makes nothing', async () => {
    const {service, sessionRepository} = setup();

    await expect(service.listProjectSessions('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    await expect(service.createProjectSession('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
    expect(sessionRepository.createSession).not.toHaveBeenCalled();
  });
});

describe("work items' sessions", () => {
  it("makes a new one each time, with the agent the host runs: the work item's own, or a column's", async () => {
    const {service, sessionRepository} = setup([]);

    const first = await service.createWorkItemSession('p1', 'w1');
    const second = await service.createWorkItemSession('p1', 'w1', 'review');

    expect(first).toMatchObject({
      id: 's-new-1',
      workItemId: 'w1',
      columnId: null,
    });
    expect(second).toMatchObject({id: 's-new-2', columnId: 'review'});
    expect(sessionRepository.createSession.mock.calls).toEqual([
      [{projectId: 'p1', workItemId: 'w1', columnId: null, agent: 'fake'}],
      [{projectId: 'p1', workItemId: 'w1', columnId: 'review', agent: 'fake'}],
    ]);
  });

  it("lists a work item's sessions, oldest first, with what each is doing", async () => {
    const {service, lives} = setup([
      session('s1'),
      session('s2', 'w1'),
      session('s3', 'w1'),
      session('s4', 'w2'),
    ]);
    lives.set('s3', liveMock({status: 'working', queued: []}));

    expect(
      (await service.listWorkItemSessions('w1')).map(s => [s.id, s.status]),
    ).toEqual([
      ['s2', 'idle'],
      ['s3', 'working'],
    ]);
  });
});

/** What the person sent the session, as its log keeps it. */
const prompt = (sessionId: string, seq: number, text: string) => ({
  id: `e${sessionId}-${seq}`,
  sessionId,
  seq,
  createdAt: new Date(seq),
  type: 'prompt',
  data: {text},
});

describe('chats', () => {
  it('names each chat by the first line of its first message, untitled until one is sent', async () => {
    const {service, events} = setup([session('s1'), session('s2')]);
    events.push(
      prompt('s1', 2, '\n  Plan the k8s deploy  \nfor LinkHQ'),
      prompt('s1', 5, 'And the rollback'),
    );

    const chats = await service.listProjectSessions('p1');

    expect(chats.map(c => [c.id, c.title])).toEqual([
      ['s1', 'Plan the k8s deploy'],
      ['s2', null],
    ]);
  });

  it('makes a new chat untitled', async () => {
    const {service} = setup([]);

    expect(await service.createProjectSession('p1')).toMatchObject({
      title: null,
    });
  });

  it('deletes a chat, stopping its turn and letting its live state go first', async () => {
    const {service, sessionRepository, agentHost, lives} = setup([
      session('s1'),
      session('s2'),
    ]);
    const live = liveMock({status: 'working', queued: []});
    lives.set('s1', live);

    await service.removeProjectSession('s1');

    expect(live.stop).toHaveBeenCalledOnce();
    expect(live.close).toHaveBeenCalledOnce();
    expect(agentHost.forget).toHaveBeenCalledWith('s1');
    expect(sessionRepository.deleteSession).toHaveBeenCalledWith('s1');
    expect(live.stop.mock.invocationCallOrder[0]!).toBeLessThan(
      sessionRepository.deleteSession.mock.invocationCallOrder[0]!,
    );
    expect((await service.listProjectSessions('p1')).map(c => c.id)).toEqual([
      's2',
    ]);
  });

  it("refuses a work item's session, or one that doesn't exist, deleting nothing", async () => {
    const {service, sessionRepository} = setup([session('w1', 'item-1')]);

    await expect(service.removeProjectSession('w1')).rejects.toStrictEqual(
      new NotAChatError('w1'),
    );
    await expect(service.removeProjectSession('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
    expect(sessionRepository.deleteSession).not.toHaveBeenCalled();
  });
});

describe('log', () => {
  it("saves tukod's own event through the session's live session", async () => {
    const {service, lives} = setup();

    const event = await service.log('s1', 'moved', {to: 'Review'});

    expect(lives.get('s1')?.log).toHaveBeenCalledWith('moved', {to: 'Review'});
    expect(event).toMatchObject({type: 'moved', data: {to: 'Review'}});
  });

  it('refuses a session that does not exist, and starts nothing for it', async () => {
    const {service, agentHost} = setup();

    await expect(service.log('nope', 'moved', {})).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
    expect(agentHost.liveSession).not.toHaveBeenCalled();
  });
});

describe('readContext', () => {
  it("reads it through the session's live session", async () => {
    const {service, lives} = setup();

    expect(await service.readContext('s1')).toEqual(SAMPLE_CONTEXT);
    expect(lives.get('s1')?.readContext).toHaveBeenCalledOnce();
  });

  it('refuses a session that does not exist, and starts nothing for it', async () => {
    const {service, agentHost} = setup();

    await expect(service.readContext('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
    expect(agentHost.liveSession).not.toHaveBeenCalled();
  });
});

describe('lastContext', () => {
  const read = (
    sessionId: string,
    seq: number,
    minute: number,
    used: number,
  ) => ({
    id: `e${seq}`,
    sessionId,
    seq,
    createdAt: new Date(Date.UTC(2026, 10, 28, 10, minute)),
    type: 'context',
    data: {...SAMPLE_CONTEXT, used},
  });

  it('is the latest read in its log, and when it was', async () => {
    const {service, events} = setup();
    events.push(
      read('s1', 1, 1, 1000),
      {
        id: 'e2',
        sessionId: 's1',
        seq: 2,
        createdAt: now,
        type: 'message',
        data: {text: 'Hi', messageId: null},
      },
      read('s1', 3, 5, 2000),
      read('s2', 1, 9, 3000),
    );

    expect(await service.lastContext('s1')).toEqual({
      report: {...SAMPLE_CONTEXT, used: 2000},
      at: new Date(Date.UTC(2026, 10, 28, 10, 5)),
    });
  });

  it('is null while it was never read', async () => {
    const {service} = setup();

    expect(await service.lastContext('s1')).toBeNull();
  });

  it('refuses a session that does not exist', async () => {
    const {service} = setup();

    await expect(service.lastContext('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
  });
});

describe('afterTurn', () => {
  it("waits for the session's live session's turn to end", async () => {
    const {service, lives} = setup();
    let end!: () => void;
    const live = liveMock({status: 'working', queued: []});
    live.afterTurn.mockReturnValue(
      new Promise(resolve => {
        end = resolve;
      }),
    );
    lives.set('s1', live);
    let over = false;

    const waiting = service.afterTurn('s1').then(() => {
      over = true;
    });
    await Promise.resolve();
    expect(over).toBe(false);
    end();
    await waiting;

    expect(over).toBe(true);
  });

  it('resolves at once for a session with nothing running', async () => {
    const {service, agentHost} = setup();

    await service.afterTurn('s1');

    expect(agentHost.liveSession).not.toHaveBeenCalled();
  });
});

describe('getSession', () => {
  it('gives what its live session is doing', async () => {
    const {service, lives} = setup();
    lives.set('s1', liveMock({status: 'working', queued: ['two']}));

    expect(await service.getSession('s1')).toEqual({
      ...session(),
      status: 'working',
      queued: ['two'],
    });
  });

  it('refuses a session that does not exist', async () => {
    const {service} = setup();

    await expect(service.getSession('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
  });
});

describe('send', () => {
  it("hands the prompt to the session's live session, made for it the first time", async () => {
    const {service, agentHost, lives} = setup();

    expect(await service.send('s1', 'hello', {whenBusy: 'interrupt'})).toBe(
      'end_turn',
    );
    await service.send('s1', 'again');

    expect(agentHost.liveSession).toHaveBeenCalledWith(
      's1',
      expect.any(Function),
    );
    expect(lives.size).toBe(1);
    expect(lives.get('s1')?.send.mock.calls).toEqual([
      ['hello', {whenBusy: 'interrupt'}],
      ['again', undefined],
    ]);
  });

  it('makes a LiveSession for that session id', () => {
    const {service, agentHost} = setup();

    void service.send('s1', 'hello');

    const create = agentHost.liveSession.mock.calls[0]?.[1];
    const made = create?.();
    expect(made).toBeInstanceOf(LiveSession);
    expect(made?.sessionId).toBe('s1');
  });
});

describe('onStatus', () => {
  it("tells each listener every session's new status, with its id, until it is stopped", async () => {
    vi.useRealTimers();
    const {service, agentHost} = setup([session('s1'), session('s2')]);
    void service.send('s1', 'hello');
    void service.send('s2', 'hello');
    const [one, two] = agentHost.liveSession.mock.calls.map(([, create]) =>
      create(),
    );
    const heard: Array<[string, string]> = [];
    const later: string[] = [];
    const stop = service.onStatus((id, {status}) => heard.push([id, status]));
    service.onStatus(id => later.push(id));

    // Each turn starts, and fails at once: there is no agent.
    await one?.send('Hi').catch(() => {});
    await vi.waitFor(() =>
      expect(heard).toEqual([
        ['s1', 'working'],
        ['s1', 'idle'],
      ]),
    );
    stop();
    await two?.send('Hi').catch(() => {});

    await vi.waitFor(() => expect(later).toEqual(['s1', 's1', 's2', 's2']));
    expect(heard).toHaveLength(2);
  });
});

describe('stop', () => {
  it("stops the session's live session", async () => {
    const {service, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);

    await service.stop('s1');

    expect(live.stop).toHaveBeenCalledOnce();
  });

  it('does nothing for a session with nothing running', async () => {
    const {service, agentHost} = setup();

    await service.stop('s1');

    expect(agentHost.liveSession).not.toHaveBeenCalled();
  });

  it('stops every live session at once', async () => {
    const {service, lives} = setup();
    const one = liveMock();
    const two = liveMock();
    lives.set('s1', one).set('s2', two);

    await service.stopAll();

    expect(one.stop).toHaveBeenCalledOnce();
    expect(two.stop).toHaveBeenCalledOnce();
  });
});

describe('answerPermission', () => {
  it("hands the answer to the session's live session", () => {
    const {service, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);

    service.answerPermission('s1', 'call-1', 'allow');

    expect(live.answerPermission).toHaveBeenCalledWith('call-1', 'allow');
  });

  it('refuses when nothing is running in the session', () => {
    const {service} = setup();

    expect(() =>
      service.answerPermission('s1', 'call-1', 'allow'),
    ).toThrowError(new PermissionRequestNotFoundError('call-1'));
  });
});

describe('watch', () => {
  it("watches the session's live session from the position given", () => {
    const {service, lives} = setup();
    const watcher = () => {};

    service.watch('s1', watcher, 4);

    expect(lives.get('s1')?.watch).toHaveBeenCalledWith(watcher, 4);
  });
});

describe('listEvents', () => {
  it("gives the session's whole saved log", async () => {
    const {service, events} = setup();
    const event = {
      id: 'e1',
      sessionId: 's1',
      seq: 1,
      createdAt: now,
      type: 'prompt',
      data: {text: 'hello'},
    };
    events.push(event, {...event, id: 'e2', sessionId: 's2'});

    expect(await service.listEvents('s1')).toEqual([event]);
  });
});

describe('latestEvent', () => {
  const event = (sessionId: string, seq: number, type: string) => ({
    id: `${sessionId}-e${seq}`,
    sessionId,
    seq,
    createdAt: now,
    type,
    data: {},
  });

  it("gives the session's latest event of the types asked, from its repository", async () => {
    const {service, events, sessionEventRepository} = setup();
    events.push(
      event('s1', 1, 'move_refused'),
      event('s1', 2, 'moved'),
      event('s1', 3, 'message'),
      event('s2', 4, 'moved'),
    );

    expect(await service.latestEvent('s1', ['move_refused', 'moved'])).toEqual(
      event('s1', 2, 'moved'),
    );
    expect(await service.latestEvent('s1', ['finished'])).toBeNull();
    expect(sessionEventRepository.getLatestEvent.mock.calls).toEqual([
      ['s1', ['move_refused', 'moved']],
      ['s1', ['finished']],
    ]);
    expect(sessionEventRepository.listEventsBySession).not.toHaveBeenCalled();
  });
});
