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
import {LiveSession, type StatusUpdate, type TurnCause} from './live-session';
import {
  ChatStartedError,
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
  workflowId: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
};

/** A chat, or with a task, one of the task's sessions. */
const session = (
  id = 's1',
  {
    taskId = null,
    story = false,
    agentId = null,
  }: {
    taskId?: string | null;
    story?: boolean;
    agentId?: string | null;
  } = {},
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId,
  story,
  agentId,
  agent: 'fake',
  agentSessionId: null,
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

/** A session of task t1's named agent `agentId`. */
const taskSession = (id: string, agentId = 'build') =>
  session(id, {taskId: 't1', agentId});

/** Task t1's story. */
const story = (id: string) => session(id, {taskId: 't1', story: true});

/** A prompt that waits for the turn to end, by its words. */
const waiting = (text: string) => ({
  id: `q-${text}`,
  text,
  images: [],
  at: new Date(0),
});

/** A live session as SessionService sees it: what it is doing, and its calls. */
function liveMock(status: StatusUpdate = {status: 'idle', queued: []}) {
  return {
    status,
    currentItem: null as string | null,
    currentCause: null as TurnCause | null,
    causes: [] as TurnCause[],
    workOn: vi.fn<LiveSession['workOn']>(),
    send: vi.fn<LiveSession['send']>().mockResolvedValue('end_turn'),
    stop: vi.fn<LiveSession['stop']>().mockResolvedValue(),
    sendQueuedNow: vi.fn<LiveSession['sendQueuedNow']>().mockResolvedValue(),
    removeQueued: vi.fn<LiveSession['removeQueued']>(),
    answerPermission: vi.fn<LiveSession['answerPermission']>(),
    watch: vi.fn<LiveSession['watch']>().mockReturnValue(() => {}),
    log: vi
      .fn<LiveSession['log']>()
      .mockImplementation((type, data, workItemId) =>
        Promise.resolve({
          id: 'e1',
          sessionId: 's1',
          seq: 1,
          createdAt: now,
          type,
          data,
          workItemId: workItemId ?? null,
        }),
      ),
    afterTurn: vi.fn<LiveSession['afterTurn']>().mockResolvedValue(),
    endConversation: vi
      .fn<LiveSession['endConversation']>()
      .mockResolvedValue(),
    close: vi.fn<LiveSession['close']>(),
    readContext: vi
      .fn<LiveSession['readContext']>()
      .mockResolvedValue(SAMPLE_CONTEXT),
    applySettings: vi.fn<LiveSession['applySettings']>().mockResolvedValue(),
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
          taskId: record.taskId ?? null,
          story: record.story ?? false,
          agentId: record.agentId ?? null,
          agentSessionId: null,
          clearedAt: null,
          told: null,
          mode: record.mode ?? null,
          model: record.model ?? null,
          effort: record.effort ?? null,
          autoCompact: record.autoCompact ?? null,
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
    // Like the real one, a task's sessions aren't the project's chats.
    listSessionsByProject: vi
      .fn<SessionRepository['listSessionsByProject']>()
      .mockImplementation(projectId =>
        Promise.resolve(
          sessions.filter(s => s.projectId === projectId && s.taskId === null),
        ),
      ),
    listSessionsByTask: vi
      .fn<SessionRepository['listSessionsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(sessions.filter(s => s.taskId === taskId)),
      ),
    // Like the real one: the agent's session for the task, but one cleared.
    findAgentSession: vi
      .fn<SessionRepository['findAgentSession']>()
      .mockImplementation((agentId, taskId) =>
        Promise.resolve(
          sessions.find(
            s =>
              s.agentId === agentId &&
              s.taskId === taskId &&
              s.clearedAt === null,
          ) ?? null,
        ),
      ),
    updateSession: vi
      .fn<SessionRepository['updateSession']>()
      .mockImplementation((id, changes) => {
        const at = sessions.findIndex(s => s.id === id);
        if (at === -1) return Promise.resolve(false);
        sessions[at] = {...(sessions[at] as SessionRecord), ...changes};
        return Promise.resolve(true);
      }),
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
    // Like the real one: from every session, in the order they happened.
    listEventsByWorkItem: vi
      .fn<SessionEventRepository['listEventsByWorkItem']>()
      .mockImplementation(workItemId =>
        Promise.resolve(
          events
            .filter(e => e.workItemId === workItemId)
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        ),
      ),
    // Like the real one: from the task's sessions, in the order they happened.
    listEventsByTask: vi
      .fn<SessionEventRepository['listEventsByTask']>()
      .mockImplementation(taskId => {
        const own = sessions.filter(s => s.taskId === taskId).map(s => s.id);
        return Promise.resolve(
          events
            .filter(e => own.includes(e.sessionId))
            .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        );
      }),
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
  const sentFileService = {
    forgetFiles: vi
      .fn<(ownerId: string) => Promise<void>>()
      .mockResolvedValue(undefined),
  };
  // SessionService only uses these methods, so only those are mocked.
  const service = new SessionService({
    projectRepository: projectRepository as unknown as ProjectRepository,
    sessionScopes,
    sessionRepository: sessionRepository as unknown as SessionRepository,
    sessionEventRepository:
      sessionEventRepository as unknown as SessionEventRepository,
    agentHost: agentHost as unknown as AgentHost<LiveSession>,
    sentFileService,
  });
  return {
    service,
    sentFileService,
    projectRepository,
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
      agent: 'fake',
    });
  });

  it("isn't one of the project's tasks' sessions", async () => {
    const {service, sessionRepository} = setup([
      taskSession('s8'),
      story('s9'),
    ]);

    expect(await service.getProjectSession('p1')).toMatchObject({
      id: 's-new-3',
      taskId: null,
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
  it("lists them oldest first, with what each is doing, leaving out tasks' sessions", async () => {
    const {service, lives} = setup([
      session('s1'),
      taskSession('s2'),
      story('s4'),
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
      taskId: null,
      agentId: null,
      status: 'idle',
    });
    expect((await service.listProjectSessions('p1')).map(s => s.id)).toEqual([
      's1',
      's-new-2',
    ]);
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: 'p1',
      agent: 'fake',
    });
  });

  it('makes a chat on the coding agent asked for', async () => {
    const {service, sessionRepository} = setup();

    expect(
      await service.createProjectSession('p1', {agent: 'antigravity'}),
    ).toMatchObject({id: 's-new-2', agent: 'antigravity'});
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: 'p1',
      agent: 'antigravity',
    });
  });

  it('makes and lists a chat with no project, without asking for one', async () => {
    const {service, sessionRepository, projectRepository} = setup();

    const made = await service.createProjectSession(null);

    expect(made).toMatchObject({id: 's-new-2', projectId: null, title: null});
    expect(sessionRepository.createSession).toHaveBeenCalledWith({
      projectId: null,
      agent: 'fake',
    });
    expect((await service.listProjectSessions(null)).map(s => s.id)).toEqual([
      's-new-2',
    ]);
    expect((await service.listProjectSessions('p1')).map(s => s.id)).toEqual([
      's1',
    ]);
    expect(sessionRepository.listSessionsByProject).toHaveBeenCalledWith(null);
    expect(projectRepository.getProject).not.toHaveBeenCalledWith(null);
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

describe('updateChat', () => {
  it("changes a chat's coding agent before it starts, and its settings any time, telling a live one", async () => {
    const {service, sessionRepository, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);

    await service.updateChat('s1', {agent: 'antigravity', mode: 'plan'});
    await service.updateChat('s1', {model: 'sonnet', autoCompact: 500_000});

    expect(sessionRepository.updateSession.mock.calls).toEqual([
      ['s1', {agent: 'antigravity', mode: 'plan'}],
      ['s1', {model: 'sonnet', autoCompact: 500_000}],
    ]);
    expect(live.applySettings).toHaveBeenCalledTimes(2);
    expect(await service.getSession('s1')).toMatchObject({
      agent: 'antigravity',
      mode: 'plan',
      model: 'sonnet',
      autoCompact: 500_000,
    });
  });

  it('keeps the coding agent of a chat already started, but takes its settings', async () => {
    const {service, sessionRepository} = setup([
      {...session('s1'), agentSessionId: 'acp-1'},
    ]);

    await expect(
      service.updateChat('s1', {agent: 'antigravity'}),
    ).rejects.toStrictEqual(new ChatStartedError('s1'));
    await service.updateChat('s1', {agent: 'fake', effort: 'high'});

    expect(sessionRepository.updateSession.mock.calls).toEqual([
      ['s1', {agent: 'fake', effort: 'high'}],
    ]);
  });

  it("refuses a task's session, or one that does not exist", async () => {
    const {service, sessionRepository} = setup([taskSession('s2')]);

    await expect(
      service.updateChat('s2', {mode: 'plan'}),
    ).rejects.toStrictEqual(new NotAChatError('s2'));
    await expect(
      service.updateChat('nope', {mode: 'plan'}),
    ).rejects.toStrictEqual(new SessionNotFoundError('nope'));
    expect(sessionRepository.updateSession).not.toHaveBeenCalled();
  });
});

describe("tasks' sessions", () => {
  it("makes a named agent's session, on its coding agent, or the one the host runs", async () => {
    const {service, sessionRepository} = setup([]);

    const build = await service.createTaskSession({
      projectId: 'p1',
      taskId: 't1',
      agentId: 'build',
    });
    const review = await service.createTaskSession({
      projectId: 'p1',
      taskId: 't1',
      agentId: 'review',
      agent: 'antigravity',
    });

    expect(build).toEqual({
      ...taskSession('s-new-1'),
      createdAt: now,
      updatedAt: now,
      status: 'idle',
      queued: [],
    });
    expect(review).toMatchObject({id: 's-new-2', agent: 'antigravity'});
    expect(sessionRepository.createSession.mock.calls).toEqual([
      [{projectId: 'p1', taskId: 't1', agentId: 'build', agent: 'fake'}],
      [
        {
          projectId: 'p1',
          taskId: 't1',
          agentId: 'review',
          agent: 'antigravity',
        },
      ],
    ]);
  });

  it("finds a named agent's session for a task, with what it is doing", async () => {
    const {service, lives, sessionRepository} = setup([
      session('s0', {taskId: 't2', agentId: 'build'}),
      taskSession('s1'),
      taskSession('s2', 'review'),
    ]);
    lives.set('s1', liveMock({status: 'working', queued: []}));

    expect(await service.findAgentSession('build', 't1')).toEqual({
      ...taskSession('s1'),
      status: 'working',
      queued: [],
    });
    expect((await service.findAgentSession('review', 't1'))?.id).toBe('s2');
    expect(await service.findAgentSession('review', 't2')).toBeNull();
    expect(sessionRepository.findAgentSession.mock.calls).toEqual([
      ['build', 't1'],
      ['review', 't1'],
      ['review', 't2'],
    ]);
  });

  it("lists a task's sessions, oldest first, with what each is doing", async () => {
    const {service, lives} = setup([
      session('chat'),
      story('s1'),
      taskSession('s2'),
      session('other', {taskId: 't2', agentId: 'build'}),
    ]);
    lives.set('s2', liveMock({status: 'waiting', queued: [waiting('two')]}));

    expect(
      (await service.listTaskSessions('t1')).map(s => [s.id, s.status]),
    ).toEqual([
      ['s1', 'idle'],
      ['s2', 'waiting'],
    ]);
  });

  it('gives everything logged for a work item, from every session, in the order it happened', async () => {
    const {service, events, sessionEventRepository} = setup();
    const at = (id: string, sessionId: string, minute: number, item: string) =>
      ({
        id,
        sessionId,
        seq: 1,
        createdAt: new Date(Date.UTC(2026, 10, 28, 10, minute)),
        type: 'message',
        data: {},
        workItemId: item,
      }) satisfies SessionEventRecord;
    events.push(
      at('e1', 'review', 5, 'w1'),
      at('e2', 'build', 1, 'w1'),
      at('e3', 'build', 2, 'w2'),
    );

    expect((await service.listWorkItemEvents('w1')).map(e => e.id)).toEqual([
      'e2',
      'e1',
    ]);
    expect(sessionEventRepository.listEventsByWorkItem).toHaveBeenCalledWith(
      'w1',
    );
  });

  it('gives everything logged for a task, from all its sessions, in the order it happened', async () => {
    const {service, events, sessionEventRepository} = setup([
      story('s1'),
      taskSession('s2'),
      session('s3', {taskId: 't2', agentId: 'build'}),
    ]);
    const at = (id: string, sessionId: string, minute: number) =>
      ({
        id,
        sessionId,
        seq: 1,
        createdAt: new Date(Date.UTC(2026, 10, 28, 10, minute)),
        type: 'message',
        data: {},
        workItemId: null,
      }) satisfies SessionEventRecord;
    events.push(at('e1', 's2', 5), at('e2', 's1', 1), at('e3', 's3', 2));

    expect((await service.listTaskEvents('t1')).map(e => e.id)).toEqual([
      'e2',
      'e1',
    ]);
    expect(sessionEventRepository.listEventsByTask).toHaveBeenCalledWith('t1');
  });

  it("reads a task's tool calls as the agent of each one's session words them", async () => {
    const {service, events} = setup([
      {...taskSession('s1'), agent: 'claude-code'},
      taskSession('s2', 'review'),
    ]);
    const data = {
      sessionUpdate: 'tool_call',
      toolCallId: 'c1',
      name: 'Bash',
      title: 'npm test',
      kind: 'execute',
      rawInput: {command: 'npm test', description: 'Run the tests'},
    };
    const call = (id: string, sessionId: string): SessionEventRecord => ({
      id,
      sessionId,
      seq: 1,
      createdAt: new Date(0),
      type: 'tool_call',
      data,
      workItemId: null,
    });
    events.push(call('e1', 's1'), call('e2', 's2'));

    expect((await service.listTaskEvents('t1')).map(e => e.data)).toEqual([
      {
        ...data,
        reading: {command: 'npm test', description: 'Run the tests'},
      },
      data,
    ]);
  });

  it('says which work item the turn running now does and what set it off, and neither when nothing runs', () => {
    const {service, lives} = setup();
    const live = liveMock({status: 'working', queued: []});
    live.currentItem = 'w2';
    live.currentCause = {event: 'comment_added', byPerson: true};
    lives.set('s1', live);

    expect(service.currentItem('s1')).toBe('w2');
    expect(service.currentCause('s1')).toEqual({
      event: 'comment_added',
      byPerson: true,
    });
    expect(service.currentItem('s2')).toBeNull();
    expect(service.currentCause('s2')).toBeNull();
  });

  it('says what set off the turn running now and those queued, and nothing when nothing runs', () => {
    const {service, lives} = setup();
    const live = liveMock({status: 'working', queued: [waiting('Hm?')]});
    live.causes = [
      {event: 'task_moved', byPerson: false},
      {event: 'comment_added', byPerson: true},
    ];
    lives.set('s1', live);

    expect(service.causes('s1')).toEqual([
      {event: 'task_moved', byPerson: false},
      {event: 'comment_added', byPerson: true},
    ]);
    expect(service.causes('s2')).toEqual([]);
  });

  it("tells a session's live session which work item is on from now on, and does nothing when nothing runs", () => {
    const {service, lives, agentHost} = setup();
    const live = liveMock({status: 'working', queued: []});
    lives.set('s1', live);

    service.workOn('s1', 'w2');
    service.workOn('s1', null);
    service.workOn('s2', 'w2');

    expect(live.workOn.mock.calls).toEqual([['w2'], [null]]);
    expect(agentHost.liveSession).not.toHaveBeenCalled();
  });

  it('keeps what a named agent was told last, in place of what it was told before', async () => {
    const {service} = setup([taskSession('s1'), taskSession('s2', 'review')]);

    await service.keepTold('s1', {W1: 'W1: Table', W2: 'W2: Index'});
    await service.keepTold('s1', {W1: 'W1: Tables'});

    expect((await service.getSession('s1')).told).toEqual({W1: 'W1: Tables'});
    expect((await service.getSession('s2')).told).toBeNull();
  });
});

describe("a task's story", () => {
  const task = {id: 't1', projectId: 'p1'};

  it('is the one its task has, with what it is doing', async () => {
    const {service, sessionRepository} = setup([
      taskSession('s1'),
      session('s2', {taskId: 't2', story: true}),
      story('s3'),
    ]);

    expect(await service.storyOf(task)).toEqual({
      ...story('s3'),
      status: 'idle',
      queued: [],
    });
    expect(sessionRepository.listSessionsByTask).toHaveBeenCalledWith('t1');
    expect(sessionRepository.createSession).not.toHaveBeenCalled();
  });

  it("is made the first time it's asked for, whatever sessions its agents have, and found after that", async () => {
    const {service, sessionRepository} = setup([taskSession('s1')]);

    const made = await service.storyOf(task);

    expect(made).toMatchObject({
      id: 's-new-2',
      taskId: 't1',
      story: true,
      agentId: null,
      status: 'idle',
    });
    expect((await service.storyOf(task)).id).toBe('s-new-2');
    expect(sessionRepository.createSession.mock.calls).toEqual([
      [{projectId: 'p1', taskId: 't1', story: true, agent: 'fake'}],
    ]);
  });

  it('is made once when two ask for it at the same time, and one for each task', async () => {
    const {service, sessionRepository} = setup([]);

    const [one, same, other] = await Promise.all([
      service.storyOf(task),
      service.storyOf(task),
      service.storyOf({id: 't2', projectId: 'p1'}),
    ]);

    expect(same.id).toBe(one.id);
    expect(other.id).not.toBe(one.id);
    expect(
      sessionRepository.createSession.mock.calls.map(([made]) => made.taskId),
    ).toEqual(['t1', 't2']);
  });

  it('can be asked for again after making it failed', async () => {
    const {service, sessionRepository} = setup([]);
    sessionRepository.createSession.mockRejectedValueOnce(
      new Error('The disk is full.'),
    );

    await expect(service.storyOf(task)).rejects.toStrictEqual(
      new Error('The disk is full.'),
    );
    expect(await service.storyOf(task)).toMatchObject({story: true});
  });
});

describe('turn hooks', () => {
  /** The real LiveSession the service makes for `id`, which runs no agent. */
  const liveFor = (
    agentHost: ReturnType<typeof setup>['agentHost'],
    id: string,
  ): LiveSession => {
    const create = agentHost.liveSession.mock.calls.find(
      ([callId]) => callId === id,
    )?.[1];
    if (!create) throw new Error(`No live session was asked for ${id}.`);
    return create();
  };

  it('tells each turn-start listener the session and the work item the turn is for, and the turn waits for them', async () => {
    vi.useRealTimers();
    const {service, agentHost} = setup([taskSession('s1')]);
    void service.send('s1', 'hello');
    const live = liveFor(agentHost, 's1');
    const heard: Array<[SessionRecord, string | null]> = [];
    let ready!: () => void;
    service.onTurnStart((record, workItemId) => {
      heard.push([record, workItemId]);
      return new Promise(resolve => {
        ready = resolve;
      });
    });

    const turn = live.send('Do W2.', {workItemId: 'w2'}).catch(() => {});
    await vi.waitFor(() => expect(heard).toEqual([[taskSession('s1'), 'w2']]));
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(agentHost.run).not.toHaveBeenCalled();
    ready();
    await turn;

    expect(agentHost.run).toHaveBeenCalledOnce();
  });

  it('tells of no work item when the turn names none, and nothing once stopped', async () => {
    vi.useRealTimers();
    const {service, agentHost} = setup([taskSession('s1')]);
    void service.send('s1', 'hello');
    const live = liveFor(agentHost, 's1');
    const heard: Array<string | null> = [];
    const stop = service.onTurnStart((_, workItemId) => {
      heard.push(workItemId);
      return Promise.resolve();
    });

    await live.send('Hi').catch(() => {});
    stop();
    await live.send('Again').catch(() => {});

    expect(heard).toEqual([null]);
  });

  it('starts the turn even when a turn-start listener fails, and tells the others', async () => {
    vi.useRealTimers();
    const {service, agentHost} = setup([taskSession('s1')]);
    void service.send('s1', 'hello');
    const live = liveFor(agentHost, 's1');
    const heard: Array<string | null> = [];
    service.onTurnStart(() => Promise.reject(new Error('snapshot failed')));
    service.onTurnStart((_, workItemId) => {
      heard.push(workItemId);
      return Promise.resolve();
    });

    await live.send('Hi', {workItemId: 'w4'}).catch(() => {});

    expect(heard).toEqual(['w4']);
    expect(agentHost.run).toHaveBeenCalledOnce();
  });

  it('tells each turn-end listener the session, its work item, how the turn ended and what set it off, until it is stopped', async () => {
    vi.useRealTimers();
    const {service, agentHost} = setup([taskSession('s1')]);
    void service.send('s1', 'hello');
    const live = liveFor(agentHost, 's1');
    const cause = {event: 'task_moved', byPerson: false};
    const ends: unknown[] = [];
    const stop = service.onTurnEnd((record, workItemId, end) =>
      ends.push([record, workItemId, end]),
    );

    await live.send('Hi', {workItemId: 'w3', cause}).catch(() => {});
    await vi.waitFor(() =>
      expect(ends).toEqual([
        [
          taskSession('s1'),
          'w3',
          {
            stopReason: null,
            failure: {
              reason: 'error',
              message: 'No agent runs in these tests.',
            },
            cause,
            prompt: {text: 'Hi', images: [], cause},
            startedAt: expect.any(Date) as Date,
          },
        ],
      ]),
    );
    stop();
    await live.send('Again').catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 10));

    expect(ends).toHaveLength(1);
  });

  it('resolves once every turn that ended has reached the turn-end listeners', async () => {
    vi.useRealTimers();
    const {service, agentHost, sessionRepository} = setup([taskSession('s1')]);
    void service.send('s1', 'hello');
    const live = liveFor(agentHost, 's1');
    await live.afterTurn();
    await service.told();
    const ends: unknown[] = [];
    service.onTurnEnd((_, workItemId) => ends.push(workItemId));
    // A slow database: the listeners hear well after the turn is over.
    sessionRepository.getSession.mockImplementation(
      () =>
        new Promise(resolve =>
          setTimeout(() => resolve(taskSession('s1')), 30),
        ),
    );

    await live.send('Hi', {workItemId: 'w3'}).catch(() => {});
    await service.told();

    expect(ends).toEqual(['w3']);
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
  workItemId: null,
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

  it('deletes a chat with the files sent in it, stopping its turn and letting its live state go first', async () => {
    const {service, sentFileService, sessionRepository, agentHost, lives} =
      setup([session('s1'), session('s2')]);
    const live = liveMock({status: 'working', queued: []});
    lives.set('s1', live);

    await service.removeProjectSession('s1');

    expect(live.stop).toHaveBeenCalledOnce();
    expect(live.close).toHaveBeenCalledOnce();
    expect(agentHost.forget).toHaveBeenCalledWith('s1');
    expect(sessionRepository.deleteSession).toHaveBeenCalledWith('s1');
    expect(sentFileService.forgetFiles.mock.calls).toEqual([['s1']]);
    expect(live.stop.mock.invocationCallOrder[0]!).toBeLessThan(
      sessionRepository.deleteSession.mock.invocationCallOrder[0]!,
    );
    expect((await service.listProjectSessions('p1')).map(c => c.id)).toEqual([
      's2',
    ]);
  });

  it('deletes a chat only once its stopped turn has ended and saved what it said', async () => {
    const {service, sessionRepository, lives} = setup([session('s1')]);
    const live = liveMock({status: 'working', queued: []});
    let ended!: () => void;
    live.afterTurn.mockReturnValue(
      new Promise<void>(resolve => {
        ended = resolve;
      }),
    );
    lives.set('s1', live);

    const removing = service.removeProjectSession('s1');
    await vi.waitFor(() => expect(live.afterTurn).toHaveBeenCalledOnce());
    expect(sessionRepository.deleteSession).not.toHaveBeenCalled();
    ended();
    await removing;

    expect(sessionRepository.deleteSession).toHaveBeenCalledWith('s1');
    expect(live.stop.mock.invocationCallOrder[0]!).toBeLessThan(
      live.afterTurn.mock.invocationCallOrder[0]!,
    );
  });

  it("refuses a task's session, or one that doesn't exist, deleting nothing", async () => {
    const {service, sessionRepository} = setup([
      taskSession('build'),
      story('story'),
    ]);

    for (const id of ['build', 'story']) {
      await expect(service.removeProjectSession(id)).rejects.toStrictEqual(
        new NotAChatError(id),
      );
    }
    await expect(service.removeProjectSession('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
    expect(sessionRepository.deleteSession).not.toHaveBeenCalled();
  });
});

describe('log', () => {
  it("saves tukod's own event through the session's live session, tagged with the work item given", async () => {
    const {service, lives} = setup();

    const event = await service.log('s1', 'moved', {to: 'Review'}, 'w2');
    await service.log('s1', 'note', {});

    expect(lives.get('s1')?.log.mock.calls).toEqual([
      ['moved', {to: 'Review'}, 'w2'],
      ['note', {}, undefined],
    ]);
    expect(event).toMatchObject({
      type: 'moved',
      data: {to: 'Review'},
      workItemId: 'w2',
    });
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
    workItemId: null,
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
        workItemId: null,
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
    lives.set('s1', liveMock({status: 'working', queued: [waiting('two')]}));

    expect(await service.getSession('s1')).toEqual({
      ...session(),
      status: 'working',
      queued: [waiting('two')],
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

describe('endSession', () => {
  it('stops its turn, and once that is saved lets its conversation go, keeping the session as it is', async () => {
    const {service, lives, agentHost, sessionRepository} = setup([
      taskSession('s1'),
    ]);
    const live = liveMock({status: 'working', queued: []});
    let ended!: () => void;
    live.afterTurn.mockReturnValue(
      new Promise<void>(resolve => {
        ended = resolve;
      }),
    );
    lives.set('s1', live);

    const ending = service.endSession('s1');
    await vi.waitFor(() => expect(live.afterTurn).toHaveBeenCalledOnce());
    expect(live.stop).toHaveBeenCalledOnce();
    expect(live.endConversation).not.toHaveBeenCalled();
    ended();
    await ending;

    expect(live.endConversation).toHaveBeenCalledOnce();
    expect(agentHost.forget.mock.calls).toEqual([['s1']]);
    expect(live.endConversation.mock.invocationCallOrder[0]).toBeLessThan(
      agentHost.forget.mock.invocationCallOrder[0] ?? Number.NaN,
    );
    expect(sessionRepository.updateSession).not.toHaveBeenCalled();
  });

  it("lets an agent go that doesn't stop, or answer, within ten seconds each", async () => {
    vi.useFakeTimers();
    try {
      const {service, lives, agentHost} = setup([taskSession('s1')]);
      const live = liveMock({status: 'working', queued: []});
      live.afterTurn.mockReturnValue(new Promise(() => {}));
      live.endConversation.mockReturnValue(new Promise(() => {}));
      lives.set('s1', live);

      const ending = service.endSession('s1');
      await vi.advanceTimersByTimeAsync(19_999);
      expect(agentHost.forget).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(1);
      await ending;

      expect(agentHost.forget).toHaveBeenCalledWith('s1');
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing for one that is not running', async () => {
    const {service, agentHost} = setup([taskSession('s1')]);

    await service.endSession('s1');

    expect(agentHost.forget).not.toHaveBeenCalled();
  });
});

describe('clearSession', () => {
  it("stops its turn, forgets its conversation, and marks it cleared, so it is no longer its agent's", async () => {
    const {service, lives, agentHost, sessionRepository} = setup([
      taskSession('s1'),
    ]);
    const live = liveMock({status: 'working', queued: []});
    lives.set('s1', live);

    await service.clearSession('s1');

    expect(live.stop).toHaveBeenCalledOnce();
    expect(agentHost.forget).toHaveBeenCalledWith('s1');
    expect(live.stop.mock.invocationCallOrder[0]).toBeLessThan(
      agentHost.forget.mock.invocationCallOrder[0] ?? Number.NaN,
    );
    expect(sessionRepository.updateSession.mock.calls).toEqual([
      ['s1', {clearedAt: now}],
    ]);
    expect(await service.findAgentSession('build', 't1')).toBeNull();
  });

  it('refuses a session that does not exist', async () => {
    const {service, sessionRepository} = setup();

    await expect(service.clearSession('nope')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
    expect(sessionRepository.updateSession).not.toHaveBeenCalled();
  });
});

describe('stop', () => {
  it("stops the session's live session", async () => {
    const {service, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);

    await service.stop('s1');

    expect(live.stop.mock.calls).toEqual([[undefined]]);
  });

  it('stops only the turns it is told to', async () => {
    const {service, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);
    const only = {running: false, queued: () => true};

    await service.stop('s1', only);

    expect(live.stop.mock.calls).toEqual([[only]]);
  });

  it('sends a queued prompt now, or drops it, in its live session', async () => {
    const {service, lives} = setup();
    const live = liveMock();
    lives.set('s1', live);

    await service.sendQueuedNow('s1', 'q1');
    service.removeQueued('s1', 'q2');

    expect(live.sendQueuedNow.mock.calls).toEqual([['q1']]);
    expect(live.removeQueued.mock.calls).toEqual([['q2']]);
  });

  it('does nothing for a session with nothing running', async () => {
    const {service, agentHost} = setup();

    await service.stop('s1');
    await service.sendQueuedNow('s1', 'q1');
    service.removeQueued('s1', 'q1');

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
      workItemId: null,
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
    workItemId: null,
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
