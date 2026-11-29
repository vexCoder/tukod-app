import type {
  ProjectRecord,
  ProjectRepository,
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AgentHost} from './agent-host';
import {LiveSession, type StatusUpdate} from './live-session';
import {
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
): SessionRecord => ({
  id,
  projectId: 'p1',
  workItemId,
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
    // Like the real one, a work item's sessions aren't the project's own.
    getSessionByProject: vi
      .fn<SessionRepository['getSessionByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(
          sessions.find(
            s => s.projectId === projectId && s.workItemId === null,
          ) ?? null,
        ),
      ),
    listSessionsByWorkItem: vi
      .fn<SessionRepository['listSessionsByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(sessions.filter(s => s.workItemId === workItemId)),
      ),
  };
  const sessionEventRepository = {
    listEventsBySession: vi
      .fn<SessionEventRepository['listEventsBySession']>()
      .mockImplementation(sessionId =>
        Promise.resolve(events.filter(e => e.sessionId === sessionId)),
      ),
  };
  type Live = ReturnType<typeof liveMock>;
  const agentHost = {
    agentId: 'fake',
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
  return {service, sessionRepository, agentHost, lives, events};
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('getProjectSession', () => {
  it('gives back the session the project has, idle when nothing runs it', async () => {
    const {service, sessionRepository} = setup();

    expect(await service.getProjectSession('p1')).toEqual({
      ...session(),
      status: 'idle',
      queued: [],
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

describe("work items' sessions", () => {
  it('makes a new one each time, with the agent the host runs', async () => {
    const {service, sessionRepository} = setup([]);

    const first = await service.createWorkItemSession('p1', 'w1');
    const second = await service.createWorkItemSession('p1', 'w1');

    expect(first).toMatchObject({id: 's-new-1', workItemId: 'w1'});
    expect(second.id).toBe('s-new-2');
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: 'p1',
      workItemId: 'w1',
      agent: 'fake',
    });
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
