import {AgentLoginRequiredError, type Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {servicesFor} from './services';
import {
  AgentExitedError,
  AgentHost,
  type LiveSession,
  PermissionRequestNotFoundError,
  ProjectNotFoundError,
  SessionNotFoundError,
  SessionService,
  sessionScopes,
  type SessionUpdate,
} from '../src/index';

let db: Database;
let agent: FakeAgent;
let projectId: string;
/** The agent host of the last service made: the app's, as it would be. */
let host: AgentHost<LiveSession>;

/**
 * A SessionService on the shared database, with its own fake agent program.
 * `askThePerson` stands in for a session whose options leave what the agent
 * may do to the person, as work items' sessions will. The project's own
 * session decides by its read-only rule, so it never asks.
 */
function service(
  withAgent = agent,
  {
    askThePerson = false,
    start = () => Promise.resolve(withAgent),
  }: {askThePerson?: boolean; start?: () => Promise<Agent>} = {},
): SessionService {
  const {projectService, workItemSessionService} = servicesFor(db);
  if (askThePerson) {
    const projectOptions = projectService.sessionOptions.bind(projectService);
    projectService.sessionOptions = async id => {
      const {canUseTool: _, ...options} = await projectOptions(id);
      return options;
    };
  }
  host = new AgentHost({agentStarter: {agentId: 'fake', start}});
  return new SessionService({
    projectRepository: db.projects,
    sessionScopes: sessionScopes(() => ({
      projectService,
      workItemSessionService,
    })),
    sessionRepository: db.sessions,
    sessionEventRepository: db.sessionEvents,
    agentHost: host,
  });
}

const log = async (sessionId: string) =>
  (await db.sessionEvents.listEventsBySession(sessionId)).map(e => [
    e.type,
    e.data,
  ]);

const types = async (sessionId: string) =>
  (await log(sessionId)).map(([type]) => type);

/** An update, short enough to compare. */
function short(update: SessionUpdate): string {
  if (update.type === 'event') {
    return `event ${update.event.seq} ${update.event.type}`;
  }
  if (update.type === 'text') return `text ${update.chunk.text}`;
  return `status ${update.status}`;
}

beforeEach(async () => {
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  agent = new FakeAgent();
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: 'W:\\work\\tukod',
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await db.close();
});

describe("a project's session", () => {
  it('is made the first time, idle, and found again after that', async () => {
    const sessions = service();

    const first = await sessions.getProjectSession(projectId);
    const again = await sessions.getProjectSession(projectId);

    expect(again).toEqual(first);
    expect(first).toMatchObject({
      projectId,
      agent: 'fake',
      agentSessionId: null,
      status: 'idle',
      queued: [],
    });
  });

  it('is refused for a project that does not exist', async () => {
    await expect(service().getProjectSession('nope')).rejects.toStrictEqual(
      new ProjectNotFoundError('nope'),
    );
  });
});

describe("a project's chats", () => {
  it('are many, each its own conversation with the agent; the latest is the one found', async () => {
    const sessions = service();
    const first = await sessions.getProjectSession(projectId);
    await sessions.send(first.id, 'one');

    const second = await sessions.createProjectSession(projectId);
    await sessions.send(second.id, 'two');

    expect(
      (await sessions.listProjectSessions(projectId)).map(s => s.id),
    ).toEqual([first.id, second.id]);
    expect((await sessions.getProjectSession(projectId)).id).toBe(second.id);
    // Each has its own conversation with the agent.
    expect(agent.started.map(s => [s.how, s.id])).toEqual([
      ['new', 'acp-1'],
      ['new', 'acp-2'],
    ]);
    expect(await log(second.id)).toEqual([
      ['prompt', {text: 'two'}],
      ['message', {text: 'You said: two', messageId: null}],
      ['stop', {stopReason: 'end_turn'}],
    ]);
  });

  it("leave out the project's work items' sessions, and another project's chats", async () => {
    const sessions = service();
    const chat = await sessions.createProjectSession(projectId);
    const task = await db.tasks.createTask({
      projectId,
      title: 'Sessions',
      goal: '',
      scope: '',
      type: 'feat',
    });
    const item = await db.workItems.createWorkItem({
      taskId: task.id,
      title: 'Schema',
      description: '',
      columnId: null,
      milestoneId: null,
      goalIds: [],
      questionIds: [],
      tagIds: [],
    });
    await sessions.createWorkItemSession(projectId, item.id);
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: 'W:\\work\\other',
      baseBranch: 'dev',
    });
    await sessions.createProjectSession(other.id);

    expect(
      (await sessions.listProjectSessions(projectId)).map(s => s.id),
    ).toEqual([chat.id]);
  });
});

describe('send', () => {
  it("starts the agent with the project's options, and saves everything it does, in order", async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);

    expect(await sessions.send(id, 'hello')).toBe('end_turn');

    expect(agent.started.map(s => [s.how, s.id, s.options.cwd])).toEqual([
      ['new', 'acp-1', 'W:\\work\\tukod'],
    ]);
    expect(agent.started[0]?.options.systemPrompt?.text).toContain(
      '# Project: tukod',
    );
    expect(await log(id)).toEqual([
      ['prompt', {text: 'hello'}],
      ['message', {text: 'You said: hello', messageId: null}],
      ['stop', {stopReason: 'end_turn'}],
    ]);
    expect((await db.sessions.getSession(id))?.agentSessionId).toBe('acp-1');
  });

  it('keeps talking to the same agent session after the first message', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);

    await sessions.send(id, 'one');
    await sessions.send(id, 'two');

    expect(agent.started.map(s => s.how)).toEqual(['new']);
  });

  it('resumes the conversation after a restart', async () => {
    const {id} = await service().getProjectSession(projectId);
    await service().send(id, 'one');

    const afterRestart = service();
    await afterRestart.send(id, 'two');

    expect(agent.started.map(s => [s.how, s.id])).toEqual([
      ['new', 'acp-1'],
      ['resume', 'acp-1'],
    ]);
  });

  it('starts over when the agent no longer has the conversation, and logs why', async () => {
    const {id} = await service().getProjectSession(projectId);
    await service().send(id, 'one');

    const freshAgent = new FakeAgent();
    await service(freshAgent).send(id, 'two');

    expect(freshAgent.started.map(s => s.how)).toEqual(['new']);
    expect(await types(id)).toEqual([
      'prompt',
      'message',
      'stop',
      'resume_failed',
      'prompt',
      'message',
      'stop',
    ]);
    expect((await db.sessionEvents.listEventsBySession(id))[3]?.data).toEqual({
      message: 'No conversation found with session ID: acp-1',
    });
  });

  it("lets the project's options decide what the agent asks to do, without asking the person", async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);

    await sessions.send(id, 'ask edit');
    await sessions.send(id, 'ask read');

    const replies = (await log(id)).filter(([type]) => type === 'message');
    expect(replies).toEqual([
      ['message', {text: 'It was rejected.', messageId: null}],
      ['message', {text: 'It was allowed.', messageId: null}],
    ]);
    expect(await types(id)).not.toContain('permission_asked');
  });

  it('refuses a session that does not exist', async () => {
    await expect(service().send('nope', 'hello')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
  });
});

describe('queueing, interrupting and stopping', () => {
  it('queues a prompt sent while the agent works, and interrupts with one that must go now', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const first = sessions.send(id, 'wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const later = sessions.send(id, 'later');
    expect((await sessions.getSession(id)).queued).toEqual(['later']);

    const now = sessions.send(id, 'now', {whenBusy: 'interrupt'});

    expect(await Promise.all([first, now, later])).toEqual([
      'cancelled',
      'end_turn',
      'end_turn',
    ]);
    expect(
      (await log(id)).filter(([type]) => type === 'prompt').map(([, d]) => d),
    ).toEqual([{text: 'wait'}, {text: 'now'}, {text: 'later'}]);
  });

  it("stops every session's turn, and drops what was queued", async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const other = await db.projects.createProject({
      name: 'other',
      key: 'OTH',
      path: 'W:\\work\\other',
      baseBranch: 'dev',
    });
    const {id: otherId} = await sessions.getProjectSession(other.id);
    const turns = [sessions.send(id, 'wait'), sessions.send(otherId, 'wait')];
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(2));
    turns.push(sessions.send(id, 'dropped'));

    await sessions.stopAll();

    expect(await Promise.all(turns)).toEqual([
      'cancelled',
      'cancelled',
      'cancelled',
    ]);
    for (const sessionId of [id, otherId]) {
      expect(await types(sessionId)).toEqual([
        'prompt',
        'cancel',
        'message',
        'stop',
      ]);
      expect((await sessions.getSession(sessionId)).status).toBe('idle');
    }
  });
});

describe('failed turns', () => {
  it('are logged with why', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);

    await expect(sessions.send(id, 'fail')).rejects.toThrow(
      'The agent hit an error.',
    );
    await expect(sessions.send(id, 'login')).rejects.toBeInstanceOf(
      AgentLoginRequiredError,
    );

    expect(await log(id)).toEqual([
      ['prompt', {text: 'fail'}],
      ['failed', {reason: 'error', message: 'The agent hit an error.'}],
      ['prompt', {text: 'login'}],
      [
        'failed',
        {reason: 'login_required', message: 'Log in to the agent first.'},
      ],
    ]);
  });

  it('fail when the agent program exits, and the next prompt starts it again and resumes', async () => {
    let started = 0;
    const sessions = service(agent, {
      start: () => {
        started += 1;
        return Promise.resolve(agent);
      },
    });
    const {id} = await sessions.getProjectSession(projectId);
    const turn = sessions.send(id, 'wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    agent.exit(1);

    await expect(turn).rejects.toStrictEqual(new AgentExitedError(1));
    expect(await sessions.send(id, 'again')).toBe('end_turn');
    expect(started).toBe(2);
    expect(agent.started.map(s => [s.how, s.id])).toEqual([
      ['new', 'acp-1'],
      ['resume', 'acp-1'],
    ]);
    expect((await log(id)).slice(0, 2)).toEqual([
      ['prompt', {text: 'wait'}],
      [
        'failed',
        {
          reason: 'agent_exited',
          message: 'The agent program stopped, with exit code 1.',
        },
      ],
    ]);
  });
});

describe('permission questions', () => {
  it('reach the person when the options leave it to them, and the turn goes on with their answer', async () => {
    const sessions = service(agent, {askThePerson: true});
    const {id} = await sessions.getProjectSession(projectId);
    const turn = sessions.send(id, 'ask edit');
    await vi.waitFor(async () =>
      expect((await sessions.getSession(id)).status).toBe('waiting'),
    );

    sessions.answerPermission(id, 'call-1', 'allow');

    expect(await turn).toBe('end_turn');
    expect(await types(id)).toEqual([
      'prompt',
      'permission_asked',
      'permission',
      'message',
      'stop',
    ]);
    expect((await log(id))[3]?.[1]).toEqual({
      text: 'It was allowed.',
      messageId: null,
    });
    expect(() => sessions.answerPermission(id, 'call-1', 'allow')).toThrowError(
      new PermissionRequestNotFoundError('call-1'),
    );
  });
});

describe('watch', () => {
  it('hears the status, what was saved after a position, the live text, then everything new, in order', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    await sessions.send(id, 'one');
    const heard: string[] = [];
    const unwatch = sessions.watch(id, update => heard.push(short(update)), 2);

    await sessions.send(id, 'two');
    await vi.waitFor(() => expect(heard.at(-1)).toBe('status idle'));
    unwatch();
    await sessions.send(id, 'three');

    expect(heard).toEqual([
      'status idle',
      'event 3 stop',
      'status working',
      'event 4 prompt',
      'text You ',
      'text said: ',
      'text two',
      'event 5 message',
      'event 6 stop',
      'status idle',
    ]);
    expect((await sessions.listEvents(id)).length).toBe(9);
  });

  it('hears the text streamed so far when it starts mid-message', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const turn = sessions.send(id, 'wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const heard: string[] = [];

    sessions.watch(id, update => heard.push(short(update)));

    await vi.waitFor(() =>
      expect(heard).toEqual([
        'status working',
        'event 1 prompt',
        'text You said: wait',
      ]),
    );
    agent.sessions[0]?.finish();
    await turn;
  });
});

describe('close', () => {
  it('closes the agent program through the host', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    await sessions.send(id, 'hello');

    await host.close();

    expect(agent.closed).toBe(true);
  });
});
