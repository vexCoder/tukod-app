import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {AgentLoginRequiredError, type Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {homeChatInstructions} from '../src/features/prompts/built-in';
import {servicesFor} from './services';
import {
  AgentExitedError,
  AgentHost,
  ChatStartedError,
  NOT_SIGNED_IN,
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
/** Where the files sent with messages are kept. */
let sentFileRoot: string;
/** The agent host of the last service made: the app's, as it would be. */
let host: AgentHost<LiveSession>;

/**
 * A SessionService on the shared database, with its own fake agent program.
 * Its sessions start with the options the app's own services give them: a
 * project's chat in the project's folder, answering nothing for the person.
 */
function service(
  withAgent = agent,
  {
    start = () => Promise.resolve(withAgent),
  }: {start?: () => Promise<Agent>} = {},
): SessionService {
  const {
    projectService,
    agentSessionService,
    codingAgentService,
    sentFileService,
  } = servicesFor(db, {sentFileRoot});
  host = new AgentHost({agentStarter: {agentId: 'fake', start}});
  return new SessionService({
    projectRepository: db.projects,
    sessionScopes: sessionScopes(() => ({
      projectService,
      agentSessionService,
      codingAgentService,
      sentFileService,
    })),
    sessionRepository: db.sessions,
    sessionEventRepository: db.sessionEvents,
    agentHost: host,
    sentFileService,
  });
}

const log = async (sessionId: string) =>
  (await db.sessionEvents.listEventsBySession(sessionId)).map(e => [
    e.type,
    e.data,
  ]);

const types = async (sessionId: string) =>
  (await log(sessionId)).map(([type]) => type);

/** A ready-made workflow: a task's sessions are its named agents'. */
async function workflow() {
  const {workflowService} = servicesFor(db);
  await workflowService.seedWorkflows();
  const [first] = await workflowService.listWorkflows();
  return workflowService.getWorkflow(first?.id as string);
}

/** An update, short enough to compare. */
function short(update: SessionUpdate): string {
  if (update.type === 'event') {
    return `event ${update.event.seq} ${update.event.type}`;
  }
  if (update.type === 'text') return `text ${update.chunk.text}`;
  return `status ${update.status}`;
}

beforeEach(async () => {
  sentFileRoot = mkdtempSync(join(tmpdir(), 'tukod-sent-'));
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
  rmSync(sentFileRoot, {recursive: true, force: true});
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

describe('a chat with no project', () => {
  it("runs in tukod's own folder with only the workflow tools, listed apart from the projects' chats", async () => {
    const sessions = service();
    const own = await sessions.createProjectSession(projectId);
    const home = await sessions.createProjectSession(null);

    expect(await sessions.send(home.id, 'hello')).toBe('end_turn');

    expect(home).toMatchObject({projectId: null, title: null});
    expect(
      (await sessions.listProjectSessions(null)).map(s => [s.id, s.title]),
    ).toEqual([[home.id, 'hello']]);
    expect(
      (await sessions.listProjectSessions(projectId)).map(s => s.id),
    ).toEqual([own.id]);
    expect((await sessions.getProjectSession(null)).id).toBe(home.id);
    const [started] = agent.started;
    expect(started?.options.cwd).toBe(join(tmpdir(), 'tukod-test-home'));
    expect(started?.options.systemPrompt?.text).toBe(homeChatInstructions());
    expect(started?.options.tools?.map(t => t.name)).toEqual([
      'list_workflows',
      'get_workflow',
      'list_node_types',
      'create_workflow',
      'duplicate_workflow',
      'rename_workflow',
      'remove_workflow',
      'add_column',
      'update_column',
      'remove_column',
      'add_named_agent',
      'update_named_agent',
      'remove_named_agent',
      'add_node',
      'update_node',
      'remove_node',
      'add_wire',
      'remove_wire',
    ]);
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

  it("leave out the project's tasks' sessions, and another project's chats", async () => {
    const sessions = service();
    const chat = await sessions.createProjectSession(projectId);
    const task = await db.tasks.createTask({
      projectId,
      title: 'Sessions',
      overview: '',
      scope: [],
      leftOut: '',
      type: 'feat',
    });
    const {agents} = await workflow();
    const story = await sessions.storyOf(task);
    const build = await sessions.createTaskSession({
      projectId,
      taskId: task.id,
      agentId: agents[0]?.id as string,
    });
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
    expect((await sessions.listTaskSessions(task.id)).map(s => s.id)).toEqual([
      story.id,
      build.id,
    ]);
  });
});

describe("a task's sessions", () => {
  it('are its story, made once, and one for each of its agents, until it is cleared; what they log is told in the order it happened', async () => {
    const sessions = service();
    const task = await db.tasks.createTask({
      projectId,
      title: 'Sessions',
      overview: '',
      scope: [],
      leftOut: '',
      type: 'feat',
    });
    const other = await db.tasks.createTask({
      projectId,
      title: 'Another',
      overview: '',
      scope: [],
      leftOut: '',
      type: 'feat',
    });
    const {agents} = await workflow();
    const build = agents[0]?.id as string;

    const [story, same] = await Promise.all([
      sessions.storyOf(task),
      sessions.storyOf(task),
    ]);
    expect(same.id).toBe(story.id);
    expect(await sessions.storyOf(task)).toEqual(story);
    expect(story).toMatchObject({
      taskId: task.id,
      story: true,
      agentId: null,
    });

    expect(await sessions.findAgentSession(build, task.id)).toBeNull();
    const made = await sessions.createTaskSession({
      projectId,
      taskId: task.id,
      agentId: build,
    });
    expect(await sessions.findAgentSession(build, task.id)).toEqual(made);
    expect(await sessions.findAgentSession(build, other.id)).toBeNull();

    await sessions.log(story.id, 'moved', {to: 'In progress'});
    await sessions.log(made.id, 'finished', {outcome: 'Done.'});
    await sessions.log(story.id, 'moved', {to: 'Review'});
    await sessions.log((await sessions.storyOf(other)).id, 'moved', {});
    expect(
      (await sessions.listTaskEvents(task.id)).map(e => [e.type, e.data]),
    ).toEqual([
      ['moved', {to: 'In progress'}],
      ['finished', {outcome: 'Done.'}],
      ['moved', {to: 'Review'}],
    ]);

    await sessions.clearSession(made.id);
    expect(await sessions.findAgentSession(build, task.id)).toBeNull();
    expect((await sessions.listTaskSessions(task.id)).map(s => s.id)).toEqual([
      story.id,
      made.id,
    ]);
  });
});

describe("a chat's coding agent and settings", () => {
  it("starts on its coding agent's defaults with its own settings on top, takes new ones mid-conversation, and keeps its coding agent once started", async () => {
    const sessions = service();
    const {codingAgentService} = servicesFor(db);
    await codingAgentService.setDefaults('fake', {
      mode: 'auto',
      model: 'sonnet',
      autoCompact: 'off',
    });
    const chat = await sessions.createProjectSession(projectId);
    await sessions.updateChat(chat.id, {effort: 'high', autoCompact: 400_000});

    await sessions.send(chat.id, 'hello');
    const [opened] = agent.sessions;
    expect(agent.started[0]?.options).toMatchObject({
      mode: 'auto',
      model: 'sonnet',
      effort: 'high',
      autoCompact: 400_000,
    });
    expect([
      opened?.mode,
      ...(opened?.settings ?? []).map(s => s.value),
    ]).toEqual(['auto', 'sonnet', 'high']);

    await sessions.updateChat(chat.id, {model: 'opus', mode: 'default'});
    expect(opened?.sets).toEqual([['model', 'opus']]);
    expect(opened?.modes).toEqual(['default']);
    await expect(
      sessions.updateChat(chat.id, {agent: 'antigravity'}),
    ).rejects.toStrictEqual(new ChatStartedError(chat.id));
    expect(await sessions.getSession(chat.id)).toMatchObject({
      agent: 'fake',
      mode: 'default',
      model: 'opus',
      effort: 'high',
    });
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

  it('gives the agent the pictures sent with the text, and saves them with the prompt', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await sessions.send(id, 'what is this', {images: [shot]});

    expect((await log(id))[0]).toEqual([
      'prompt',
      {text: 'what is this', images: [shot]},
    ]);
  });

  it('gives the agent a file sent with the text, let into the folder of only its own, until the chat is deleted', async () => {
    const sessions = service();
    const {sentFileService} = servicesFor(db, {sentFileRoot});
    const {id} = await sessions.getProjectSession(projectId);
    const content = Buffer.from('id,name\n1,Acme');
    const file = await sentFileService.keepFile(id, {
      name: 'my clients.csv',
      content,
    });

    await sessions.send(id, 'check this', {files: [file]});

    expect(readFileSync(file.path)).toEqual(content);
    expect(agent.started[0]?.options.additionalDirectories).toEqual([
      join(sentFileRoot, id),
    ]);
    expect((await log(id))[0]).toEqual([
      'prompt',
      {text: 'check this', files: [file]},
    ]);
    await sessions.removeProjectSession(id);
    expect(existsSync(join(sentFileRoot, id))).toBe(false);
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

  it('tells who listens as each turn starts, before the agent hears it, how it ended and what set it off, with the work item it does', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const task = await db.tasks.createTask({
      projectId,
      title: 'Sessions',
      overview: '',
      scope: [],
      leftOut: '',
      type: 'feat',
    });
    const item = await db.workItems.createWorkItem({
      taskId: task.id,
      title: 'Schema',
      description: '',
      milestoneId: null,
      goalIds: [],
      labelIds: [],
    });
    const heard: unknown[] = [];
    sessions.onTurnStart(async (session, workItemId) => {
      // The agent hasn't been told yet: the turn waits for this.
      heard.push(['start', session.id, workItemId, await types(session.id)]);
    });
    sessions.onTurnEnd((session, workItemId, end) => {
      heard.push(['end', session.id, workItemId, end]);
    });

    const cause = {event: 'task_moved', byPerson: false};
    await sessions.send(id, 'one', {workItemId: item.id, cause});
    await expect(sessions.send(id, 'fail')).rejects.toThrow(
      'The agent hit an error.',
    );

    await vi.waitFor(() => expect(heard).toHaveLength(4));
    const startedAt = expect.any(Date) as Date;
    expect(heard).toEqual([
      ['start', id, item.id, []],
      [
        'end',
        id,
        item.id,
        {
          stopReason: 'end_turn',
          failure: null,
          cause,
          prompt: {text: 'one', images: [], cause},
          startedAt,
        },
      ],
      ['start', id, null, ['prompt', 'message', 'stop']],
      [
        'end',
        id,
        null,
        {
          stopReason: null,
          failure: {reason: 'error', message: 'The agent hit an error.'},
          cause: {event: null, byPerson: true},
          prompt: {text: 'fail', images: []},
          startedAt,
        },
      ],
    ]);
    // What set it off is kept with the prompt, when it was given.
    expect((await log(id)).filter(([type]) => type === 'prompt')).toEqual([
      ['prompt', {text: 'one', cause}],
      ['prompt', {text: 'fail'}],
    ]);
    // What the turn logged is tagged with its work item.
    expect(
      (await db.sessionEvents.listEventsBySession(id)).map(e => [
        e.type,
        e.workItemId,
      ]),
    ).toEqual([
      ['prompt', item.id],
      ['message', item.id],
      ['stop', item.id],
      ['prompt', null],
      ['failed', null],
    ]);
  });

  it('refuses a session that does not exist', async () => {
    await expect(service().send('nope', 'hello')).rejects.toStrictEqual(
      new SessionNotFoundError('nope'),
    );
  });
});

describe('queueing, interrupting and stopping', () => {
  it('sends one that is queued now, and drops another, so the agent never gets it', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const turns = [sessions.send(id, 'wait')];
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    turns.push(
      sessions.send(id, 'one', {id: 'm1'}),
      sessions.send(id, 'two', {id: 'm2'}),
      sessions.send(id, 'three', {id: 'm3'}),
    );

    sessions.removeQueued(id, 'm1');
    await sessions.sendQueuedNow(id, 'm3');

    expect(await Promise.all(turns)).toEqual([
      'cancelled',
      'cancelled',
      'end_turn',
      'end_turn',
    ]);
    expect(
      (await sessions.listEvents(id))
        .filter(e => e.type === 'prompt')
        .map(e => e.data),
    ).toEqual([
      {text: 'wait'},
      {text: 'three', id: 'm3'},
      {text: 'two', id: 'm2'},
    ]);
  });

  it('queues a prompt sent while the agent works, and interrupts with one that must go now', async () => {
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);
    const first = sessions.send(id, 'wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const later = sessions.send(id, 'later');
    expect((await sessions.getSession(id)).queued.map(q => q.text)).toEqual([
      'later',
    ]);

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

  it('stops a turn that is still starting the agent: it never goes on once the agent is up', async () => {
    let started: (agent: Agent) => void = () => {};
    const starting = new Promise<Agent>(resolve => {
      started = resolve;
    });
    const sessions = service(agent, {start: () => starting});
    const {id} = await sessions.getProjectSession(projectId);
    const turn = sessions.send(id, 'wait');
    await vi.waitFor(async () =>
      expect((await sessions.getSession(id)).status).toBe('working'),
    );

    await sessions.stop(id);
    started(agent);

    try {
      // A turn that went on would wait here for good.
      const ended = await Promise.race([
        turn,
        new Promise(resolve => setTimeout(() => resolve('still going'), 2000)),
      ]);
      expect(ended).toBe('cancelled');
      expect((await sessions.getSession(id)).status).toBe('idle');
    } finally {
      for (const session of agent.sessions) session.finish();
      await turn.catch(() => {});
      // What hears the turn end reads the database: let it, before it closes.
      await new Promise(resolve => setTimeout(resolve, 100));
    }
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

describe('signing in', () => {
  it('is needed once an agent that can not say so itself refuses a turn for want of one, until a login works', async () => {
    const silent = Object.assign(new FakeAgent(), {saysLogin: false});
    const {codingAgentService} = servicesFor(db, {agent: silent});
    const sessions = service();
    const stop = codingAgentService.watchLogins(sessions);
    const status = async () => (await codingAgentService.listAgents())[0];

    // It opens a session: no login from tukod is asked for.
    expect(await status()).toMatchObject({status: 'ready', problem: null});

    const {id} = await sessions.getProjectSession(projectId);
    await sessions.send(id, 'hello');
    expect((await status())?.status).toBe('ready');
    await expect(sessions.send(id, 'login')).rejects.toBeInstanceOf(
      AgentLoginRequiredError,
    );

    await vi.waitFor(async () =>
      expect(await status()).toMatchObject({
        status: 'login',
        problem: NOT_SIGNED_IN,
      }),
    );
    await codingAgentService.login('fake', 'fake-login');
    expect(await status()).toMatchObject({status: 'ready', problem: null});
    stop();
  });

  it('needs a login again once logged out of, and then runs the same chat', async () => {
    const {codingAgentService} = servicesFor(db);
    const sessions = service();
    const status = async () =>
      (await codingAgentService.listAgents())[0]?.status;
    const {id} = await sessions.getProjectSession(projectId);
    await codingAgentService.login('fake', 'fake-login');
    await sessions.send(id, 'hello');

    await codingAgentService.logout('fake');

    expect(await status()).toBe('login');
    await codingAgentService.login('fake', 'fake-login');
    expect(await status()).toBe('ready');
    await sessions.send(id, 'again');
    expect((await log(id)).filter(([type]) => type === 'prompt')).toEqual([
      ['prompt', {text: 'hello'}],
      ['prompt', {text: 'again'}],
    ]);
  });
});

describe('failed turns', () => {
  it("are logged with why when the agent can't see the pictures sent", async () => {
    agent.canSeeImages = false;
    const sessions = service();
    const {id} = await sessions.getProjectSession(projectId);

    await expect(
      sessions.send(id, 'look', {
        images: [{mimeType: 'image/png', data: 'AAAA'}],
      }),
    ).rejects.toThrow("This agent can't see pictures.");

    expect(await log(id)).toEqual([
      ['failed', {reason: 'error', message: "This agent can't see pictures."}],
    ]);
  });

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
  it("reach the person, since tukod answers nothing for them, even in the project's chat, and the turn goes on with their answer", async () => {
    const sessions = service();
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

  it("hears each tool call with what it says, read as its coding agent words it, saved long ago or just now, while the log keeps the agent's own update", async () => {
    const sessions = service();
    const {id} = await sessions.createProjectSession(projectId, {
      agent: 'claude-code',
    });
    const call = {
      sessionUpdate: 'tool_call',
      toolCallId: 'c1',
      name: 'Bash',
      title: 'npm test',
      kind: 'execute',
      rawInput: {command: 'npm test', description: 'Run the tests'},
    };
    const result = {
      sessionUpdate: 'tool_call_update',
      toolCallId: 'c1',
      status: 'completed',
      content: [
        {
          type: 'content',
          content: {type: 'text', text: '```console\n2 passed\n```'},
        },
      ],
      _meta: {claudeCode: {toolName: 'Bash'}},
    };
    await db.sessionEvents.createEvent({
      sessionId: id,
      createdAt: new Date(0),
      type: 'tool_call',
      data: call,
    });

    const heard: unknown[] = [];
    sessions.watch(id, update => {
      if (update.type === 'event') heard.push(update.event.data);
    });
    await sessions.log(id, 'tool_update', result);

    await vi.waitFor(() =>
      expect(heard).toEqual([
        {
          ...call,
          reading: {command: 'npm test', description: 'Run the tests'},
        },
        {...result, reading: {output: '2 passed'}},
      ]),
    );
    expect(await log(id)).toEqual([
      ['tool_call', call],
      ['tool_update', result],
    ]);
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
