import {
  AgentLoginRequiredError,
  type Agent,
  type SessionOptions,
} from '@tukod/infra-agent';
import {FakeAgent, SAMPLE_CONTEXT} from '@tukod/infra-agent/testing';
import type {
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AgentHost, AgentRun} from './agent-host';
import {
  LiveSession,
  type SessionUpdate,
  type StatusUpdate,
  sentPrompt,
  type TurnCause,
  type TurnHooks,
} from './live-session';
import {
  AgentExitedError,
  PermissionRequestNotFoundError,
  SessionNotFoundError,
} from './session.errors';
import type {SessionScopes} from './session.service';

/** Options with a rule of their own: reads are allowed, nothing else. */
const options: SessionOptions = {
  cwd: 'W:\\work\\tukod',
  systemPrompt: {mode: 'append', text: '# Project: tukod'},
  tools: [],
  canUseTool: ({toolCall}) => (toolCall.kind === 'read' ? 'allow' : 'reject'),
};

/** Options with no rule of their own: the person decides. */
const {canUseTool: _, ...askThePerson} = options;

const session = (agentSessionId: string | null = null): SessionRecord => ({
  id: 's1',
  projectId: 'p1',
  taskId: null,
  story: false,
  agentId: null,
  agent: 'fake',
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  agentSessionId,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

/** The session of a task's named agent. */
const ofBuild = (): SessionRecord => ({
  ...session(),
  taskId: 't1',
  agentId: 'build',
});

/** What set off a prompt the person sent. */
const byPerson = {event: null, byPerson: true};

/** What a turn was sent, when that is only its text. */
const prompt = (text: string) => ({text, images: []});

/** When a turn started, where which moment it was doesn't matter. */
const startedAt = expect.any(Date) as Date;

/**
 * Behaves like AgentHost: one run of the program at a time, and a new one
 * once the last exited or never started.
 */
function hostFor(agent: FakeAgent, start: () => Promise<Agent>) {
  let current: (AgentRun & {hasExited: boolean}) | null = null;
  let failed = false;
  const run = vi.fn<(agentId?: string) => AgentRun>(() => {
    if (current && !current.hasExited && !failed) return current;
    failed = false;
    let exit!: (error: Error) => void;
    const exited = new Promise<never>((_, reject) => {
      exit = reject;
    });
    exited.catch(() => {});
    const next = {agent: start(), exited, hasExited: false};
    next.agent.catch(() => {
      if (current === next) failed = true;
    });
    agent.onExit(code => {
      next.hasExited = true;
      exit(new AgentExitedError(code));
    });
    current = next;
    return next;
  });
  return {host: {run} as unknown as AgentHost<LiveSession>, run};
}

/**
 * Mocks that answer the way the real ones do: `stored` holds the sessions,
 * and events get the next number in their session.
 */
function setup(
  stored: SessionRecord[] = [session()],
  {
    agent = new FakeAgent(),
    start = () => Promise.resolve(agent),
    sessionOptions = options,
  }: {
    agent?: FakeAgent;
    start?: () => Promise<Agent>;
    sessionOptions?: SessionOptions;
  } = {},
) {
  const sessions = [...stored];
  const events: SessionEventRecord[] = [];
  // Like the real scopes: p1's sessions start with its options.
  const sessionScopes = {
    sessionOptions: vi
      .fn<SessionScopes['sessionOptions']>()
      .mockImplementation(record =>
        record.projectId === 'p1'
          ? Promise.resolve(sessionOptions)
          : Promise.reject(new ProjectNotFoundError(record.projectId ?? '')),
      ),
  };
  const sessionRepository = {
    getSession: vi
      .fn<SessionRepository['getSession']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.find(s => s.id === id) ?? null),
      ),
    updateSession: vi
      .fn<SessionRepository['updateSession']>()
      .mockImplementation((id, changes) => {
        const at = sessions.findIndex(s => s.id === id);
        if (at === -1) return Promise.resolve(false);
        sessions[at] = {...(sessions[at] as SessionRecord), ...changes};
        return Promise.resolve(true);
      }),
  };
  const sessionEventRepository = {
    createEvent: vi
      .fn<SessionEventRepository['createEvent']>()
      .mockImplementation(event => {
        const seq =
          events.filter(e => e.sessionId === event.sessionId).length + 1;
        const record = {
          id: `e${events.length + 1}`,
          seq,
          ...event,
          workItemId: event.workItemId ?? null,
        };
        events.push(record);
        return Promise.resolve(record);
      }),
    listEventsBySession: vi
      .fn<SessionEventRepository['listEventsBySession']>()
      .mockImplementation((sessionId, afterSeq = 0) =>
        Promise.resolve(
          events.filter(e => e.sessionId === sessionId && e.seq > afterSeq),
        ),
      ),
    getLatestEvent: vi
      .fn<SessionEventRepository['getLatestEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events
            .filter(e => e.sessionId === sessionId && types.includes(e.type))
            .at(-1) ?? null,
        ),
      ),
    getFirstEvent: vi
      .fn<SessionEventRepository['getFirstEvent']>()
      .mockImplementation((sessionId, types) =>
        Promise.resolve(
          events.find(
            e => e.sessionId === sessionId && types.includes(e.type),
          ) ?? null,
        ),
      ),
  };
  const {host, run} = hostFor(agent, start);
  const statuses: StatusUpdate[] = [];
  // Like SessionService's: the turn waits for `before`; `after` only hears.
  const turnHooks = {
    before: vi.fn<TurnHooks['before']>().mockResolvedValue(),
    after: vi.fn<TurnHooks['after']>(),
  };
  // LiveSession only uses these methods, so only those are mocked.
  const live = new LiveSession('s1', {
    agentHost: host,
    sessionScopes,
    sessionRepository: sessionRepository as unknown as SessionRepository,
    sessionEventRepository:
      sessionEventRepository as unknown as SessionEventRepository,
    onStatus: status => statuses.push(status),
    turnHooks,
  });
  /** The types of the saved events, in order. */
  const log = () => events.map(e => e.type);
  return {
    live,
    run,
    sessionRepository,
    sessionEventRepository,
    sessionScopes,
    events,
    agent,
    log,
    statuses,
    turnHooks,
  };
}

/** A prompt in the queue, by its words. */
const waiting = (text: string): unknown => expect.objectContaining({text});

/** Everything a watcher hears, short enough to compare. */
function hear(live: LiveSession, afterSeq?: number) {
  const heard: string[] = [];
  const unwatch = live.watch((update: SessionUpdate) => {
    if (update.type === 'event') {
      heard.push(`event ${update.event.seq} ${update.event.type}`);
    } else if (update.type === 'text') {
      heard.push(`text ${update.chunk.text}`);
    } else {
      heard.push(
        `status ${update.status} [${update.queued.map(q => q.text).join(', ')}]`,
      );
    }
  }, afterSeq);
  return {heard, unwatch};
}

describe('send', () => {
  it("starts a new agent session with its scope's options, and keeps the agent's id", async () => {
    const {live, sessionRepository, sessionScopes, agent} = setup();

    expect(await live.send('hello')).toBe('end_turn');

    expect(sessionScopes.sessionOptions).toHaveBeenCalledWith(session());
    expect(agent.started).toEqual([{how: 'new', id: 'acp-1', options}]);
    expect(sessionRepository.updateSession).toHaveBeenCalledWith('s1', {
      agentSessionId: 'acp-1',
    });
  });

  it("saves each of the agent's events, in order, before it resolves", async () => {
    const {live, events} = setup();

    await live.send('hello');

    expect(events.map(e => [e.sessionId, e.seq, e.type, e.data])).toEqual([
      ['s1', 1, 'prompt', {text: 'hello'}],
      ['s1', 2, 'message', {text: 'You said: hello', messageId: null}],
      ['s1', 3, 'stop', {stopReason: 'end_turn'}],
    ]);
  });

  it("logs where a prompt the person didn't write comes from, and leaves theirs as they are", async () => {
    const {live, events} = setup();

    await Promise.all([
      live.send('Build it.', {source: {nodeId: 'n1', from: 'Workflow'}}),
      live.send('Looks odd', {view: "TUK-3's board"}),
      live.send('Review it.', {source: {from: 'Workflow'}}),
    ]);

    expect(
      events.filter(e => e.type !== 'stop').map(e => [e.type, e.data]),
    ).toEqual([
      ['prompt', {text: 'Build it.', source: {nodeId: 'n1', from: 'Workflow'}}],
      ['message', {text: 'You said: Build it.', messageId: null}],
      [
        'prompt',
        {
          text: 'Looks odd',
          context: "The person is looking at TUK-3's board.",
        },
      ],
      ['message', {text: 'You said: Looks odd', messageId: null}],
      ['prompt', {text: 'Review it.', source: {from: 'Workflow'}}],
      ['message', {text: 'You said: Review it.', messageId: null}],
    ]);
  });

  it('gives the agent the pictures sent with a prompt, even one that waited its turn', async () => {
    const {live, events} = setup();
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await Promise.all([
      live.send('first'),
      live.send('this one', {images: [shot]}),
    ]);

    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'first'},
      {text: 'this one', images: [shot]},
    ]);
  });

  it('gives the agent the files sent with a prompt, and shows them on one that waits its turn', async () => {
    const {live, events} = setup();
    const plan = {name: 'plan.pdf', path: '/sent/s1/a/plan.pdf', size: 3};
    const first = live.send('first');
    const second = live.send('this one', {files: [plan]});

    expect(live.status.queued).toEqual([
      {
        id: expect.any(String),
        text: 'this one',
        images: [],
        files: [plan],
        at: expect.any(Date),
      },
    ]);
    await Promise.all([first, second]);

    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'first'},
      {text: 'this one', files: [plan]},
    ]);
  });

  it('resumes the agent session it had, and keeps its id', async () => {
    const agent = new FakeAgent();
    agent.known.add('acp-old');
    const {live, sessionRepository} = setup([session('acp-old')], {agent});

    await live.send('hello');

    expect(agent.started.map(s => [s.how, s.id])).toEqual([
      ['resume', 'acp-old'],
    ]);
    expect(sessionRepository.updateSession).not.toHaveBeenCalled();
  });

  it('starts over when the agent no longer has it, and logs why first', async () => {
    const {live, sessionRepository, events, agent} = setup([
      session('acp-gone'),
    ]);

    await live.send('hello');

    expect(agent.started.map(s => s.how)).toEqual(['new']);
    expect(sessionRepository.updateSession).toHaveBeenCalledWith('s1', {
      agentSessionId: 'acp-1',
    });
    expect(events[0]).toMatchObject({
      type: 'resume_failed',
      data: {message: 'No conversation found with session ID: acp-gone'},
    });
  });

  it("lets the project's canUseTool decide what the agent asks to do", async () => {
    const {live, events} = setup();

    await live.send('ask edit');
    await live.send('ask read');

    expect(events.filter(e => e.type === 'message').map(e => e.data)).toEqual([
      {text: 'It was rejected.', messageId: null},
      {text: 'It was allowed.', messageId: null},
    ]);
  });

  it("opens its agent session once, in the program's current run", async () => {
    const {live, agent, run} = setup();

    await live.send('one');
    await live.send('two');

    expect(agent.started.map(s => s.how)).toEqual(['new']);
    expect(run).toHaveBeenCalledOnce();
  });

  it('refuses a session that does not exist, before starting the agent or logging anything', async () => {
    const {live, events, run} = setup([]);

    await expect(live.send('hello')).rejects.toStrictEqual(
      new SessionNotFoundError('s1'),
    );
    expect(run).not.toHaveBeenCalled();
    expect(events).toEqual([]);
  });
});

describe('where the person is', () => {
  const board = "The person is looking at TUK-3's board.";

  /** What each prompt in the log said, and the context it carried. */
  const prompts = (events: SessionEventRecord[]) =>
    events.filter(e => e.type === 'prompt').map(e => e.data);

  it('tells the agent before the text, only when they have moved since it was last told', async () => {
    const {live, events} = setup();

    await live.send('one', {view: "TUK-3's board"});
    await live.send('two', {view: "TUK-3's board"});
    await live.send('three');
    await live.send('four', {view: "TUK-3's board"});
    await live.send('five', {view: 'W2 of TUK-3'});

    expect(prompts(events)).toEqual([
      {text: 'one', context: board},
      {text: 'two'},
      {text: 'three'},
      {text: 'four'},
      {text: 'five', context: 'The person is looking at W2 of TUK-3.'},
    ]);
  });

  it('remembers what it told the agent from the log, after a restart', async () => {
    const {live, events} = setup();
    events.push({
      id: 'e0',
      sessionId: 's1',
      seq: 1,
      createdAt: new Date(0),
      type: 'prompt',
      data: {text: 'before', context: board},
      workItemId: null,
    });

    await live.send('again', {view: "TUK-3's board"});
    await live.send('moved', {view: "the project's details"});

    expect(prompts(events).slice(1)).toEqual([
      {text: 'again'},
      {
        text: 'moved',
        context: "The person is looking at the project's details.",
      },
    ]);
  });

  it('tells the agent again when the turn that would have told it failed first', async () => {
    const agent = new FakeAgent();
    const start = vi
      .fn<() => Promise<Agent>>()
      .mockRejectedValueOnce(new Error('spawn claude ENOENT'))
      .mockResolvedValue(agent);
    const {live, events} = setup([session()], {agent, start});

    await expect(
      live.send('one', {view: "TUK-3's board"}),
    ).rejects.toStrictEqual(new Error('spawn claude ENOENT'));
    await live.send('two', {view: "TUK-3's board"});

    expect(prompts(events)).toEqual([{text: 'two', context: board}]);
  });
});

describe('a note after a prompt', () => {
  const note = 'Changed since last time:\n- Overview: Keep them';

  it('is told the agent after the text, and logged as part of it and on its own', async () => {
    const {live, agent, events} = setup();
    const told: string[] = [];
    agent.work = text => {
      told.push(text);
    };

    await Promise.all([
      live.send('Do it.', {note}),
      // The next prompt has none of its own.
      live.send('Thanks'),
    ]);

    expect(told).toEqual([`Do it.\n\n${note}`, 'Thanks']);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: `Do it.\n\n${note}`, note},
      {text: 'Thanks'},
    ]);
  });
});

describe('the answers a prompt tells', () => {
  const answers = [
    {taskId: 't1', number: 1, question: 'Which one?', answer: 'The first'},
  ];

  it('are kept with it in the queue and the log, and not with the next', async () => {
    const {live, agent, events} = setup();
    let go!: () => void;
    agent.work = text =>
      text === 'Go'
        ? new Promise<void>(resolve => {
            go = resolve;
          })
        : undefined;
    const first = live.send('Go');
    const told = live.send('Q1: The first', {answers});
    const next = live.send('Thanks');

    expect(live.status.queued.map(q => q.answers)).toEqual([
      answers,
      undefined,
    ]);
    await vi.waitFor(() => expect(go).toBeDefined());
    go();
    await Promise.all([first, told, next]);

    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'Go'},
      {text: 'Q1: The first', answers},
      {text: 'Thanks'},
    ]);
  });
});

describe('a note worked out as its turn starts', () => {
  it('keeps its place in the queue, and says what is true then', async () => {
    const {live, agent, events} = setup();
    let open = 'Q1, Q2';
    agent.work = text => {
      if (text === 'Go') open = 'Q2';
    };

    await Promise.all([
      live.send('Go'),
      live.send('Why?', {note: () => Promise.resolve(`Still open: ${open}.`)}),
      live.send('Thanks', {note: () => Promise.resolve(undefined)}),
    ]);

    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'Go'},
      {text: 'Why?\n\nStill open: Q2.', note: 'Still open: Q2.'},
      {text: 'Thanks'},
    ]);
  });
});

describe('sentPrompt', () => {
  const source = {from: 'Workflow', nodeId: 'n1'};
  const cause = {event: 'task_moved', byPerson: false};
  const images = [{mimeType: 'image/png', data: 'iVBORw0KGgo='}];
  const files = [{name: 'plan.pdf', path: '/sent/t1/a/plan.pdf', size: 3}];

  it('is what the agent was sent, from the log as from the end of its turn: without the note or where the person was', async () => {
    const {live, events, turnHooks} = setup();

    await live.send('Do it.', {
      source,
      cause,
      images,
      files,
      note: 'Changed since last time:\n- Overview: Keep them',
      view: "TUK-3's board",
    });
    await live.send('Thanks');

    const sent = [
      {text: 'Do it.', images, files, source, cause},
      {text: 'Thanks', images: []},
    ];
    expect(
      events.filter(e => e.type === 'prompt').map(e => sentPrompt(e.data)),
    ).toEqual(sent);
    expect(turnHooks.after.mock.calls.map(([, , end]) => end.prompt)).toEqual(
      sent,
    );
  });

  it('takes off only the note at the end, and is empty for a log that says nothing', () => {
    const text = 'Say this.\n\nThis.';

    expect(sentPrompt({text, note: 'This.'}).text).toBe('Say this.');
    expect(sentPrompt({text, note: 'Say this.'}).text).toBe(text);
    expect(sentPrompt({text}).text).toBe(text);
    expect(sentPrompt(null)).toEqual({text: '', images: []});
  });
});

describe('queueing and interrupting', () => {
  it('queues a prompt sent while the agent works, and runs it after', async () => {
    const {live, agent, events} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    const second = live.send('two');
    expect(live.status).toEqual({status: 'working', queued: [waiting('two')]});
    agent.sessions[0]?.finish();

    expect(await first).toBe('end_turn');
    expect(await second).toBe('end_turn');
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'wait'},
      {text: 'two'},
    ]);
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it('interrupts: stops the turn, then goes before anything queued', async () => {
    const {live, agent, events, log} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const queued = live.send('later');

    const now = live.send('now', {whenBusy: 'interrupt'});

    expect(await first).toBe('cancelled');
    expect(await now).toBe('end_turn');
    expect(await queued).toBe('end_turn');
    expect(log()).toEqual([
      'prompt',
      'cancel',
      'message',
      'stop',
      'prompt',
      'message',
      'stop',
      'prompt',
      'message',
      'stop',
    ]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'wait'},
      {text: 'now'},
      {text: 'later'},
    ]);
  });

  it('keeps with each queued prompt its sender’s id, its pictures and when, and the id in the log', async () => {
    const {live, agent, events} = setup();
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};
    const turns = [live.send('wait', {id: 'm1'})];
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    turns.push(live.send('two', {id: 'm2', images: [shot]}), live.send('two'));

    const {queued} = live.status;
    expect(queued).toEqual([
      {id: 'm2', text: 'two', images: [shot], at: expect.any(Date)},
      {id: expect.any(String), text: 'two', images: [], at: expect.any(Date)},
    ]);
    // The same words twice are still two of them.
    expect(queued[1]!.id).not.toBe('m2');
    agent.sessions[0]?.finish();
    await Promise.all(turns);
    // One its sender gave no id has none in the log.
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'wait', id: 'm1'},
      {text: 'two', id: 'm2', images: [shot]},
      {text: 'two'},
    ]);
  });

  it('sends one that is queued now: stops the turn, sends it next, and leaves the others queued', async () => {
    const {live, agent, events} = setup();
    const turns = [live.send('wait')];
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    turns.push(live.send('one'), live.send('two', {id: 'm2'}));
    const {heard} = hear(live);

    await live.sendQueuedNow('m2');

    expect(await Promise.all(turns)).toEqual([
      'cancelled',
      'end_turn',
      'end_turn',
    ]);
    expect(
      events
        .filter(e => e.type === 'prompt')
        .map(e => (e.data as {text: string}).text),
    ).toEqual(['wait', 'two', 'one']);
    // Watchers hear its new place, though as many wait as before.
    expect(heard).toContain('status working [two, one]');
  });

  it('drops one that is queued, and leaves the turn and the others alone', async () => {
    const {live, agent, events, statuses} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const dropped = live.send('one', {id: 'm1'});
    const second = live.send('two');

    live.removeQueued('m1');

    expect(await dropped).toBe('cancelled');
    expect(live.status).toEqual({status: 'working', queued: [waiting('two')]});
    await vi.waitFor(() => expect(statuses.at(-1)).toEqual(live.status));
    agent.sessions[0]?.finish();
    expect(await Promise.all([first, second])).toEqual([
      'end_turn',
      'end_turn',
    ]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'wait'},
      {text: 'two'},
    ]);
  });

  it('leaves the turn alone when the one to send now or drop was already sent', async () => {
    const {live, agent, log} = setup();
    const first = live.send('wait', {id: 'm1'});
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    await live.sendQueuedNow('m1');
    live.removeQueued('m1');

    expect(log()).toEqual(['prompt']);
    agent.sessions[0]?.finish();
    expect(await first).toBe('end_turn');
  });

  it('holds one that still has to wait once the turn is over, saying so, and sends it when a check finds it need not', async () => {
    const {live, agent, events} = setup();
    let holds = true;
    const waits = vi.fn<(sentAt: Date) => Promise<boolean>>(() =>
      Promise.resolve(holds),
    );
    const said = () =>
      events
        .filter(e => e.type === 'prompt')
        .map(e => (e.data as {text: string}).text);
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const held = live.send('later', {id: 'm1', waits});
    const [queued] = live.status.queued;
    expect(queued).not.toHaveProperty('held');

    agent.sessions[0]?.finish();
    await first;
    await vi.waitFor(() =>
      expect(live.status).toEqual({
        status: 'idle',
        queued: [{...queued, held: true}],
      }),
    );
    expect(waits.mock.calls).toEqual([[queued?.at]]);

    // What is sent meanwhile goes before it.
    expect(await live.send('answers')).toBe('end_turn');
    live.checkHeld();
    await vi.waitFor(() => expect(waits).toHaveBeenCalledTimes(2));
    expect(said()).toEqual(['wait', 'answers']);
    holds = false;
    live.checkHeld();

    expect(await held).toBe('end_turn');
    expect(said()).toEqual(['wait', 'answers', 'later']);
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it('never holds one sent while the agent is idle, or to interrupt it', async () => {
    const {live, events} = setup();
    const waits = vi.fn<() => Promise<boolean>>().mockResolvedValue(true);

    expect(await live.send('hello', {waits})).toBe('end_turn');
    const turn = live.send('wait');
    await vi.waitFor(() => expect(events.at(-1)?.data).toEqual({text: 'wait'}));
    expect(await live.send('now', {waits, whenBusy: 'interrupt'})).toBe(
      'end_turn',
    );

    expect(await turn).toBe('cancelled');
    expect(waits).not.toHaveBeenCalled();
  });

  it('sends one that is held now, or drops it, when told to', async () => {
    const {live, agent, events} = setup();
    const waits = () => Promise.resolve(true);
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const [one, two] = [
      live.send('one', {id: 'm1', waits}),
      live.send('two', {id: 'm2', waits}),
    ];
    agent.sessions[0]?.finish();
    await first;
    await vi.waitFor(() =>
      expect(live.status.queued.map(q => q.held)).toEqual([true, true]),
    );

    await live.sendQueuedNow('m2');
    expect(await two).toBe('end_turn');
    live.removeQueued('m1');

    expect(await one).toBe('cancelled');
    expect(
      events
        .filter(e => e.type === 'prompt')
        .map(e => (e.data as {text: string}).text),
    ).toEqual(['wait', 'two']);
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it('sends one all the same when what it waits for can’t be told', async () => {
    const {live, agent} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const second = live.send('later', {
      waits: () => Promise.reject(new Error('The disk is gone.')),
    });
    agent.sessions[0]?.finish();
    await first;

    expect(await second).toBe('end_turn');
  });

  it('sends an interrupt at once when the agent is not working', async () => {
    const {live} = setup();

    expect(await live.send('hello', {whenBusy: 'interrupt'})).toBe('end_turn');
  });
});

describe('reading the context', () => {
  it('asks the agent session, starting it, and logs only what it says', async () => {
    const {live, agent, log, events, statuses} = setup();

    const usage = await live.readContext();

    expect(usage).toEqual(SAMPLE_CONTEXT);
    expect(agent.sessions.map(s => s.contextReads)).toEqual([1]);
    expect(log()).toEqual(['context']);
    expect(events[0]?.data).toEqual(SAMPLE_CONTEXT);
    // It isn't the agent working for the person.
    expect(statuses.map(s => s.status)).not.toContain('working');
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it('waits for the turn running and the prompts before it, and is never among what is queued', async () => {
    const {live, agent, log} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const second = live.send('two');

    const read = live.readContext();

    expect(live.status).toEqual({status: 'working', queued: [waiting('two')]});
    agent.sessions[0]?.finish();
    expect(await read).toEqual(SAMPLE_CONTEXT);
    await first;
    await second;
    expect(log()).toEqual([
      'prompt',
      'message',
      'stop',
      'prompt',
      'message',
      'stop',
      'context',
    ]);
  });

  it('is no part of the work item the turn before it was on', async () => {
    const {live, events} = setup();
    await live.send('Do W2.', {workItemId: 'w2'});

    await live.readContext();

    expect(events.at(-1)).toMatchObject({type: 'context', workItemId: null});
  });

  it('is null from an agent that can’t say, logging nothing', async () => {
    const agent = new FakeAgent();
    agent.context = null;
    const {live, log} = setup(undefined, {agent});

    expect(await live.readContext()).toBeNull();
    expect(log()).toEqual([]);
  });

  it('is dropped, with nothing read, when the turn before it is stopped', async () => {
    const {live, agent} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const read = live.readContext();

    await live.stop();

    expect(await first).toBe('cancelled');
    expect(await read).toBeNull();
    expect(agent.sessions[0]?.contextReads).toBe(0);
  });

  it('fails for a session that does not exist, starting nothing', async () => {
    const {live, agent} = setup([]);

    await expect(live.readContext()).rejects.toStrictEqual(
      new SessionNotFoundError('s1'),
    );
    expect(agent.sessions).toEqual([]);
  });
});

describe('stop', () => {
  it('stops the turn and drops what was queued', async () => {
    const {live, agent, log} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const queued = live.send('two');

    await live.stop();

    expect(await first).toBe('cancelled');
    expect(await queued).toBe('cancelled');
    expect(log()).toEqual(['prompt', 'cancel', 'message', 'stop']);
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it('stops a turn whose agent is still starting, as soon as it is up', async () => {
    let up: (agent: Agent) => void = () => {};
    const starting = new Promise<Agent>(resolve => {
      up = resolve;
    });
    const agent = new FakeAgent();
    const {live, log} = setup(undefined, {agent, start: () => starting});
    const turn = live.send('wait');
    await vi.waitFor(() => expect(live.status.status).toBe('working'));

    await live.stop();
    up(agent);

    // A turn that went on would wait for good. It had said nothing yet.
    expect(await turn).toBe('cancelled');
    expect(log()).toEqual(['prompt', 'cancel', 'stop']);
    expect(live.status).toEqual({status: 'idle', queued: []});
  });

  it("doesn't stop the next turn when the stop came between turns", async () => {
    const {live, log} = setup();
    await live.send('one');

    await live.stop();

    expect(await live.send('two')).toBe('end_turn');
    expect(log()).toEqual([
      'prompt',
      'message',
      'stop',
      'cancel',
      'prompt',
      'message',
      'stop',
    ]);
  });

  describe('only some', () => {
    const work = {event: 'task_moved', byPerson: false};
    const comment = {event: 'comment_added', byPerson: true};
    const isWork = (cause: TurnCause) => cause.event === 'task_moved';

    /** A turn on `running`, with work, a comment, a read and a comment after it. */
    const busy = async (running: TurnCause) => {
      const made = setup();
      const {live, agent} = made;
      const turns = [live.send('wait', {cause: running})];
      await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
      turns.push(
        live.send('work', {cause: work}),
        live.send('one', {cause: comment}),
      );
      const read = live.readContext();
      turns.push(
        live.send('more work', {cause: work}),
        live.send('two', {cause: comment}),
      );
      return {...made, turns, read};
    };

    it('drops the queued prompts it says, and leaves the turn running and the rest in order', async () => {
      const {live, agent, turns, read, events, log} = await busy(comment);

      await live.stop({running: false, queued: isWork});

      expect(live.status).toEqual({
        status: 'working',
        queued: [waiting('one'), waiting('two')],
      });
      expect(log()).toEqual(['prompt']);
      agent.sessions[0]?.finish();
      expect(await Promise.all(turns)).toEqual([
        'end_turn',
        'cancelled',
        'end_turn',
        'cancelled',
        'end_turn',
      ]);
      expect(await read).toEqual(SAMPLE_CONTEXT);
      expect(
        events
          .filter(e => e.type === 'prompt' || e.type === 'context')
          .map(e => (e.data as {text?: string}).text ?? e.type),
      ).toEqual(['wait', 'one', 'context', 'two']);
    });

    it('stops the turn running too when told to, and goes on with the rest', async () => {
      const {live, turns, read} = await busy(work);

      await live.stop({running: true, queued: isWork});

      expect(await Promise.all(turns)).toEqual([
        'cancelled',
        'cancelled',
        'end_turn',
        'cancelled',
        'end_turn',
      ]);
      expect(await read).toEqual(SAMPLE_CONTEXT);
      expect(live.status).toEqual({status: 'idle', queued: []});
    });
  });

  it('does nothing when no turn is running', async () => {
    const {live, log} = setup();

    await live.stop();

    expect(log()).toEqual([]);
  });
});

describe('failed turns', () => {
  it('logs a failed turn with why, and fails the send', async () => {
    const {live, events} = setup();

    await expect(live.send('fail')).rejects.toStrictEqual(
      new Error('The agent hit an error.'),
    );

    expect(events.map(e => [e.type, e.data])).toEqual([
      ['prompt', {text: 'fail'}],
      ['failed', {reason: 'error', message: 'The agent hit an error.'}],
    ]);
  });

  it('says when the agent needs its user to log in', async () => {
    const {live, events} = setup();

    await expect(live.send('login')).rejects.toBeInstanceOf(
      AgentLoginRequiredError,
    );

    expect(events.at(-1)?.data).toEqual({
      reason: 'login_required',
      message: 'Log in to the agent first.',
    });
  });

  it('logs a failure when the agent program cannot start, and asks for a new run next time', async () => {
    const agent = new FakeAgent();
    const start = vi
      .fn<() => Promise<Agent>>()
      .mockRejectedValueOnce(new Error('spawn claude ENOENT'))
      .mockResolvedValue(agent);
    const {live, events} = setup([session()], {agent, start});

    await expect(live.send('hello')).rejects.toStrictEqual(
      new Error('spawn claude ENOENT'),
    );
    expect(events.map(e => [e.type, e.data])).toEqual([
      ['failed', {reason: 'error', message: 'spawn claude ENOENT'}],
    ]);

    expect(await live.send('hello')).toBe('end_turn');
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('fails the turn when the agent program exits, and resumes in the next run', async () => {
    const agent = new FakeAgent();
    const start = vi
      .fn<() => Promise<Agent>>()
      .mockImplementation(() => Promise.resolve(agent));
    const {live, events} = setup([session()], {agent, start});
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    agent.exit(1);

    await expect(turn).rejects.toStrictEqual(new AgentExitedError(1));
    expect(events.at(-1)?.data).toEqual({
      reason: 'agent_exited',
      message: 'The agent program stopped, with exit code 1.',
    });
    expect(await live.send('again')).toBe('end_turn');
    expect(start).toHaveBeenCalledTimes(2);
    expect(agent.started.map(s => [s.how, s.id])).toEqual([
      ['new', 'acp-1'],
      ['resume', 'acp-1'],
    ]);
  });
});

describe('permission questions', () => {
  it('puts the question to the person when the options leave it to them, and waits for the answer', async () => {
    const {live, events} = setup([session()], {sessionOptions: askThePerson});
    const turn = live.send('ask edit');
    await vi.waitFor(() => expect(live.status.status).toBe('waiting'));
    expect(events.at(-1)).toMatchObject({
      type: 'permission_asked',
      data: {toolCallId: 'call-1', toolCall: {id: 'call-1', kind: 'edit'}},
    });

    live.answerPermission('call-1', 'allow');

    expect(await turn).toBe('end_turn');
    expect(events.find(e => e.type === 'message')?.data).toEqual({
      text: 'It was allowed.',
      messageId: null,
    });
    expect(() => live.answerPermission('call-1', 'allow')).toThrowError(
      new PermissionRequestNotFoundError('call-1'),
    );
  });

  it('takes a rejection as the answer', async () => {
    const {live, events} = setup([session()], {sessionOptions: askThePerson});
    const turn = live.send('ask delete');
    await vi.waitFor(() => expect(live.status.status).toBe('waiting'));

    live.answerPermission('call-1', 'reject');

    await turn;
    expect(events.find(e => e.type === 'message')?.data).toEqual({
      text: 'It was rejected.',
      messageId: null,
    });
  });

  it('answers a waiting question as cancelled when the turn is stopped', async () => {
    const {live, events} = setup([session()], {sessionOptions: askThePerson});
    const turn = live.send('ask edit');
    await vi.waitFor(() => expect(live.status.status).toBe('waiting'));

    await live.stop();

    expect(await turn).toBe('cancelled');
    expect(events.find(e => e.type === 'permission')?.data).toMatchObject({
      decision: 'cancelled',
    });
    expect(live.status.status).toBe('idle');
    expect(() => live.answerPermission('call-1', 'allow')).toThrowError(
      new PermissionRequestNotFoundError('call-1'),
    );
  });

  it('drops a waiting question when the agent program exits', async () => {
    const {live, agent} = setup([session()], {sessionOptions: askThePerson});
    const turn = live.send('ask edit');
    await vi.waitFor(() => expect(live.status.status).toBe('waiting'));

    agent.exit(1);

    await expect(turn).rejects.toStrictEqual(new AgentExitedError(1));
    expect(live.status.status).toBe('idle');
    expect(() => live.answerPermission('call-1', 'allow')).toThrowError(
      new PermissionRequestNotFoundError('call-1'),
    );
  });

  it('never asks the person when the options have their own rule', async () => {
    const {live, events} = setup();

    await live.send('ask edit');

    expect(events.map(e => e.type)).not.toContain('permission_asked');
  });
});

describe('watch', () => {
  it('hears the status, each saved event and the live text, in order', async () => {
    const {live} = setup();
    const {heard} = hear(live);

    await live.send('hello');

    await vi.waitFor(() =>
      expect(heard).toEqual([
        'status idle []',
        'status working []',
        'event 1 prompt',
        'text You ',
        'text said: ',
        'text hello',
        'event 2 message',
        'event 3 stop',
        'status idle []',
      ]),
    );
  });

  it('first hears what was saved after the position it gives, then what is new', async () => {
    const {live} = setup();
    await live.send('one');

    const {heard} = hear(live, 1);
    await live.send('two');

    await vi.waitFor(() =>
      expect(heard.filter(h => h.startsWith('event'))).toEqual([
        'event 2 message',
        'event 3 stop',
        'event 4 prompt',
        'event 5 message',
        'event 6 stop',
      ]),
    );
  });

  it('hears the text streamed so far when it starts watching mid-message', async () => {
    const {live, agent} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    const {heard} = hear(live);

    await vi.waitFor(() =>
      expect(heard).toEqual([
        'status working []',
        'event 1 prompt',
        'text You said: wait',
      ]),
    );
    agent.sessions[0]?.finish();
    await turn;
    await vi.waitFor(() =>
      expect(heard.slice(3)).toEqual([
        'event 2 message',
        'event 3 stop',
        'status idle []',
      ]),
    );
  });

  it('hears no text left over after a turn fails', async () => {
    const {live, agent} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    agent.exit(1);
    await turn.catch(() => {});

    const {heard} = hear(live);

    await vi.waitFor(() =>
      expect(heard).toEqual([
        'status idle []',
        'event 1 prompt',
        'event 2 failed',
      ]),
    );
  });

  it('hears what is queued, and when it waits for an answer', async () => {
    const {live, agent} = setup([session()], {sessionOptions: askThePerson});
    const {heard} = hear(live);
    const first = live.send('ask edit');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const second = live.send('two');
    await vi.waitFor(() => expect(heard).toContain('status waiting [two]'));

    live.answerPermission('call-1', 'allow');
    await Promise.all([first, second]);

    await vi.waitFor(() =>
      expect(heard.filter(h => h.startsWith('status'))).toEqual([
        'status idle []',
        'status working []',
        'status waiting []',
        'status waiting [two]',
        'status working [two]',
        'status working []',
        'status idle []',
      ]),
    );
  });

  it('tells onStatus each new status once', async () => {
    const {live, agent, statuses} = setup([session()], {
      sessionOptions: askThePerson,
    });
    const {heard} = hear(live);
    const first = live.send('ask edit');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const second = live.send('two');
    await vi.waitFor(() => expect(heard).toContain('status waiting [two]'));

    live.answerPermission('call-1', 'allow');
    await Promise.all([first, second]);

    await vi.waitFor(() =>
      expect(statuses).toEqual([
        {status: 'working', queued: []},
        {status: 'waiting', queued: []},
        {status: 'waiting', queued: [waiting('two')]},
        {status: 'working', queued: [waiting('two')]},
        {status: 'working', queued: []},
        {status: 'idle', queued: []},
      ]),
    );
  });

  it('hears each status change once, also through a stop', async () => {
    const {live, agent} = setup();
    const {heard} = hear(live);
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    await live.stop();
    await turn;

    await vi.waitFor(() =>
      expect(heard.filter(h => h.startsWith('status'))).toEqual([
        'status idle []',
        'status working []',
        'status idle []',
      ]),
    );
  });

  it('hears nothing after it stops watching', async () => {
    const {live} = setup();
    const {heard, unwatch} = hear(live);
    await live.send('one');
    await vi.waitFor(() => expect(heard.at(-1)).toBe('status idle []'));

    unwatch();
    const count = heard.length;
    await live.send('two');

    expect(heard).toHaveLength(count);
  });
});

describe('log', () => {
  it("saves tukod's own event, and watchers hear it in order with the agent's", async () => {
    const {live, log} = setup();
    const {heard} = hear(live);

    await live.send('hello');
    const event = await live.log('moved', {to: 'Review'});

    expect(event).toMatchObject({seq: 4, type: 'moved', data: {to: 'Review'}});
    expect(log()).toEqual(['prompt', 'message', 'stop', 'moved']);
    await vi.waitFor(() => expect(heard.at(-1)).toBe('event 4 moved'));
  });
});

describe('afterTurn', () => {
  it('resolves once the turn running now has ended', async () => {
    const {live, agent} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    let over = false;

    const waiting = live.afterTurn().then(() => {
      over = true;
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(over).toBe(false);
    agent.sessions[0]?.finish();
    await waiting;

    expect(await turn).toBe('end_turn');
    expect(over).toBe(true);
  });

  it('resolves when the turn fails, too', async () => {
    const {live} = setup();
    const turn = live.send('fail').catch(() => 'failed');

    await live.afterTurn();

    expect(await turn).toBe('failed');
  });

  it('resolves only once all the turn logged is saved', async () => {
    const {live, agent, log, sessionEventRepository} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(log()).toEqual(['prompt']));
    // A slow database: each event is saved well after it happened.
    const save = sessionEventRepository.createEvent.getMockImplementation()!;
    sessionEventRepository.createEvent.mockImplementation(async event => {
      await new Promise(resolve => setTimeout(resolve, 20));
      return save(event);
    });

    agent.sessions[0]?.finish();
    await live.afterTurn();

    expect(log()).toEqual(['prompt', 'message', 'stop']);
    expect(await turn).toBe('end_turn');
  });

  it('waits for what is still being saved when no turn is running, and for nothing else', async () => {
    const {live, log, sessionEventRepository} = setup();
    await live.afterTurn();
    let saved!: () => void;
    const save = sessionEventRepository.createEvent.getMockImplementation()!;
    sessionEventRepository.createEvent.mockImplementationOnce(async event => {
      await new Promise<void>(resolve => {
        saved = resolve;
      });
      return save(event);
    });
    void live.log('moved', {});
    let over = false;

    const waiting = live.afterTurn().then(() => {
      over = true;
    });
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(over).toBe(false);
    saved();
    await waiting;

    expect(log()).toEqual(['moved']);
  });
});

describe('endConversation', () => {
  it('closes its conversation with the agent once, and the next prompt picks it up again', async () => {
    const {live, agent} = setup();
    await live.endConversation();
    await live.send('one');

    await live.endConversation();
    await live.endConversation();
    expect(agent.sessions.map(s => s.closed)).toEqual([1]);

    await live.send('two');
    expect(agent.started.map(({how, id}) => [how, id])).toEqual([
      ['new', 'acp-1'],
      ['resume', 'acp-1'],
    ]);
  });
});

describe('close', () => {
  it('drops what is queued, and logs no failure when the program closes after', async () => {
    const {live, agent, log} = setup();
    const first = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    const queued = live.send('two');
    const firstFailed = first.catch((error: unknown) => error);

    live.close();
    await agent.close();

    expect(await queued).toBe('cancelled');
    expect(await firstFailed).toStrictEqual(new AgentExitedError(null));
    expect(log()).toEqual(['prompt']);
  });

  it('answers a waiting question as rejected', async () => {
    const {live, events} = setup([session()], {sessionOptions: askThePerson});
    const turn = live.send('ask edit');
    await vi.waitFor(() => expect(live.status.status).toBe('waiting'));

    live.close();

    expect(await turn).toBe('end_turn');
    expect(events.find(e => e.type === 'message')?.data).toEqual({
      text: 'It was rejected.',
      messageId: null,
    });
    expect(live.status.status).toBe('idle');
  });
});

describe('the work item a turn does', () => {
  /** Each saved event's type, and the work item it is tagged with. */
  const tagged = (events: SessionEventRecord[]) =>
    events.map(e => [e.type, e.workItemId]);

  it('tags everything its turn logs with the work item it is sent for, and nothing without one', async () => {
    const {live, events} = setup([ofBuild()]);

    await live.send('Do W2.', {workItemId: 'w2'});
    await live.send('Carry on.');

    expect(tagged(events)).toEqual([
      ['prompt', 'w2'],
      ['message', 'w2'],
      ['stop', 'w2'],
      ['prompt', null],
      ['message', null],
      ['stop', null],
    ]);
  });

  it("tags tukod's own events with the work item given, else the running turn's, else none", async () => {
    const {live, agent, events, log} = setup([ofBuild()]);

    await live.log('moved', {}, 'w5');
    await live.log('note', {});
    const turn = live.send('wait', {workItemId: 'w2'});
    await vi.waitFor(() => expect(log()).toContain('prompt'));
    await live.log('during', {});
    await live.log('finished', {}, 'w3');
    agent.sessions[0]?.finish();
    await turn;
    await live.log('after', {});

    expect(tagged(events)).toEqual([
      ['moved', 'w5'],
      ['note', null],
      ['prompt', 'w2'],
      ['during', 'w2'],
      ['finished', 'w3'],
      ['message', 'w2'],
      ['stop', 'w2'],
      ['after', null],
    ]);
  });

  it('says which work item the turn running now does, and none between turns', async () => {
    const {live, agent} = setup([ofBuild()]);
    expect(live.currentItem).toBeNull();

    const turn = live.send('wait', {workItemId: 'w2'});
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    expect(live.currentItem).toBe('w2');
    agent.sessions[0]?.finish();
    await turn;

    expect(live.currentItem).toBeNull();
  });

  it('is another, or none, from when its agent turns one on or off, for what it logs then and as it ends', async () => {
    const {live, agent, events, log, turnHooks} = setup([ofBuild()]);

    const turn = live.send('wait');
    await vi.waitFor(() => expect(log()).toContain('prompt'));
    live.workOn('w1');
    expect(live.currentItem).toBe('w1');
    await live.log('first', {});
    live.workOn(null);
    expect(live.currentItem).toBeNull();
    await live.log('between', {});
    live.workOn('w2');
    agent.sessions[0]?.finish();
    await turn;

    expect(tagged(events)).toEqual([
      ['prompt', null],
      ['first', 'w1'],
      ['between', null],
      ['message', 'w2'],
      ['stop', 'w2'],
    ]);
    expect(turnHooks.after.mock.calls.map(([, item]) => item)).toEqual(['w2']);
  });

  it('is still the one its agent turned on when the turn fails', async () => {
    const {live, agent, turnHooks} = setup([ofBuild()]);

    const turn = live.send('wait', {workItemId: 'w1'});
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));
    live.workOn('w2');
    agent.exit(1);
    await turn.catch(() => {});

    expect(turnHooks.after.mock.calls.map(([, item]) => item)).toEqual(['w2']);
  });

  it('is only of the turn running: turning one on between turns does nothing, and the next turn starts with its own', async () => {
    const {live, events, log} = setup([ofBuild()]);

    live.workOn('w1');
    expect(live.currentItem).toBeNull();
    await live.log('note', {});
    const first = live.send('Do it.');
    await first;
    const second = live.send('Do W2.', {workItemId: 'w2'});
    await second;

    expect(log()).toHaveLength(7);
    expect(events.map(e => e.workItemId)).toEqual([
      null,
      null,
      null,
      null,
      'w2',
      'w2',
      'w2',
    ]);
  });
});

describe('what set a turn off', () => {
  const byComment = {event: 'comment_added', byPerson: true};

  it('says what set off the turn running now, not one still queued, and nothing between turns', async () => {
    const {live, agent, log} = setup([ofBuild()]);
    expect(live.currentCause).toBeNull();

    const first = live.send('wait', {
      cause: {event: 'task_moved', byPerson: false},
    });
    const second = live.send('wait', {cause: byComment});
    await vi.waitFor(() => expect(log()).toEqual(['prompt']));
    expect(live.currentCause).toEqual({
      event: 'task_moved',
      byPerson: false,
    });
    agent.sessions[0]?.finish();
    await first;
    await vi.waitFor(() =>
      expect(log().filter(type => type === 'prompt')).toHaveLength(2),
    );
    expect(live.currentCause).toEqual(byComment);
    agent.sessions[0]?.finish();
    await second;

    expect(live.currentCause).toBeNull();
  });

  it('says what set off the turn running now and then those queued, in order', async () => {
    const {live, agent, log} = setup([ofBuild()]);
    expect(live.causes).toEqual([]);
    const work = {event: 'task_moved', byPerson: false};

    const turns = [live.send('wait', {cause: work})];
    await vi.waitFor(() => expect(log()).toEqual(['prompt']));
    turns.push(live.send('Hm?', {cause: byComment}));
    const read = live.readContext();
    turns.push(live.send('Thanks'));
    expect(live.causes).toEqual([work, byComment, byPerson]);
    agent.sessions[0]?.finish();
    await Promise.all([...turns, read]);

    expect(live.causes).toEqual([]);
  });

  it('is nothing while only the context is read, even right after a turn', async () => {
    const {live, agent} = setup([ofBuild()]);
    await live.send('Do it.', {cause: byComment});
    let done!: () => void;
    const reading = vi.spyOn(agent.sessions[0]!, 'readContext');
    reading.mockReturnValue(
      new Promise(resolve => {
        done = () => resolve(SAMPLE_CONTEXT);
      }),
    );

    const read = live.readContext();
    await vi.waitFor(() => expect(reading).toHaveBeenCalledOnce());
    const next = live.send('Thanks');

    expect(live.currentCause).toBeNull();
    expect(live.causes).toEqual([byPerson]);
    done();
    await Promise.all([read, next]);
  });

  it('takes the person for it when none is given, or the workflow when the prompt has a source', async () => {
    const {live, turnHooks} = setup();

    await live.send('Hello');
    await live.send('Build it.', {source: {from: 'Workflow'}});

    expect(turnHooks.after.mock.calls.map(([, , end]) => end.cause)).toEqual([
      {event: null, byPerson: true},
      {event: null, byPerson: false},
    ]);
  });

  it('logs it with the prompt when it was given, after its source, and leaves the others as they are', async () => {
    const {live, events} = setup();
    const source = {from: 'Workflow', nodeId: 'n1'};

    await live.send('Fix it.', {source, cause: byComment});
    await live.send('Answered.', {cause: {event: null, byPerson: true}});
    await live.send('Thanks');

    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'Fix it.', source, cause: byComment},
      {text: 'Answered.', cause: {event: null, byPerson: true}},
      {text: 'Thanks'},
    ]);
  });
});

describe('turn hooks', () => {
  it('waits for the hook before the prompt goes to the agent, telling it the session and the work item', async () => {
    const {live, turnHooks, log} = setup([ofBuild()]);
    let ready!: () => void;
    turnHooks.before.mockReturnValue(
      new Promise(resolve => {
        ready = resolve;
      }),
    );

    const turn = live.send('hello', {workItemId: 'w2'});
    await vi.waitFor(() =>
      expect(turnHooks.before).toHaveBeenCalledWith('s1', 'w2'),
    );
    await new Promise(resolve => setTimeout(resolve, 10));
    expect(log()).toEqual([]);
    ready();

    expect(await turn).toBe('end_turn');
    expect(log()).toEqual(['prompt', 'message', 'stop']);
    expect(turnHooks.before).toHaveBeenCalledOnce();
  });

  it('runs the turn all the same when the hook fails', async () => {
    const {live, turnHooks, log} = setup();
    turnHooks.before.mockRejectedValue(new Error('snapshot failed'));

    expect(await live.send('hello')).toBe('end_turn');
    expect(log()).toEqual(['prompt', 'message', 'stop']);
  });

  it('tells the hook after each turn, with its work item, how it ended, what set it off and what was sent', async () => {
    const {live, turnHooks, log} = setup([ofBuild()]);

    await live.send('hello');
    const cause = {event: 'task_moved', byPerson: false};
    await live.send('fail', {workItemId: 'w2', cause}).catch(() => {});
    const turn = live.send('wait');
    await vi.waitFor(() =>
      expect(log().filter(type => type === 'prompt')).toHaveLength(3),
    );
    await live.stop();
    await turn;

    expect(turnHooks.after.mock.calls).toEqual([
      [
        's1',
        null,
        {
          stopReason: 'end_turn',
          failure: null,
          cause: byPerson,
          prompt: prompt('hello'),
          startedAt,
        },
      ],
      [
        's1',
        'w2',
        {
          stopReason: null,
          failure: {reason: 'error', message: 'The agent hit an error.'},
          cause,
          prompt: {...prompt('fail'), cause},
          startedAt,
        },
      ],
      [
        's1',
        null,
        {
          stopReason: 'cancelled',
          failure: null,
          cause: byPerson,
          prompt: prompt('wait'),
          startedAt,
        },
      ],
    ]);
  });

  it('tells the hook when the turn started: not when it was queued, nor when it ended', async () => {
    vi.useFakeTimers({toFake: ['Date']});
    try {
      const at = (minute: number) => new Date(Date.UTC(2026, 11, 2, 9, minute));
      const {live, agent, turnHooks, log} = setup();
      vi.setSystemTime(at(0));
      const first = live.send('wait');
      const second = live.send('wait');
      await vi.waitFor(() => expect(log()).toEqual(['prompt']));
      vi.setSystemTime(at(5));
      agent.sessions[0]?.finish();
      await first;
      await vi.waitFor(() =>
        expect(log().filter(type => type === 'prompt')).toHaveLength(2),
      );
      vi.setSystemTime(at(9));
      agent.exit(1);
      await second.catch(() => {});

      expect(
        turnHooks.after.mock.calls.map(([, , end]) => end.startedAt),
      ).toEqual([at(0), at(5)]);
    } finally {
      vi.useRealTimers();
    }
  });

  it('tells the hook why the turn failed as the log says it, when the agent program exits', async () => {
    const {live, agent, turnHooks, events} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    agent.exit(1);
    await turn.catch(() => {});

    const failure = {
      reason: 'agent_exited',
      message: 'The agent program stopped, with exit code 1.',
    };
    expect(events.find(e => e.type === 'failed')?.data).toEqual(failure);
    expect(turnHooks.after.mock.calls).toEqual([
      [
        's1',
        null,
        {
          stopReason: null,
          failure,
          cause: byPerson,
          prompt: prompt('wait'),
          startedAt,
        },
      ],
    ]);
  });

  it('tells the hook of no failure when the app closes during the turn', async () => {
    const {live, agent, turnHooks} = setup();
    const turn = live.send('wait');
    await vi.waitFor(() => expect(agent.sessions).toHaveLength(1));

    live.close();
    await agent.close();
    await turn.catch(() => {});

    expect(turnHooks.after.mock.calls).toEqual([
      [
        's1',
        null,
        {
          stopReason: null,
          failure: null,
          cause: byPerson,
          prompt: prompt('wait'),
          startedAt,
        },
      ],
    ]);
  });

  it("doesn't run the hooks for a read of the context", async () => {
    const {live, turnHooks} = setup();

    await live.readContext();

    expect(turnHooks.before).not.toHaveBeenCalled();
    expect(turnHooks.after).not.toHaveBeenCalled();
  });
});

describe('coding agent and settings', () => {
  it('runs on its own coding agent', async () => {
    const {live, run} = setup([{...session(), agent: 'antigravity'}]);

    await live.send('hello');

    expect(run).toHaveBeenCalledWith('antigravity');
  });

  it('gives a conversation already going the model, effort and mode its session is set to now', async () => {
    const {live, agent, sessionScopes} = setup();
    await live.send('hello');
    sessionScopes.sessionOptions.mockResolvedValue({
      ...options,
      mode: 'auto',
      model: 'sonnet',
      effort: 'high',
    });

    await live.applySettings();

    const [opened] = agent.sessions;
    expect(sessionScopes.sessionOptions).toHaveBeenLastCalledWith(
      session('acp-1'),
    );
    expect(opened?.sets).toEqual([
      ['model', 'sonnet'],
      ['effort', 'high'],
    ]);
    expect(opened?.modes).toEqual(['auto']);
  });

  it("leaves alone what it's already on and what its agent doesn't offer", async () => {
    const {live, agent, sessionScopes} = setup();
    await live.send('hello');
    sessionScopes.sessionOptions.mockResolvedValue({
      ...options,
      mode: 'plan',
      model: 'opus',
      effort: 'xhigh',
    });

    await live.applySettings();

    const [opened] = agent.sessions;
    expect(opened?.sets).toEqual([]);
    expect(opened?.modes).toEqual([]);
    expect(opened?.settings.map(s => s.value)).toEqual(['opus', 'low']);
  });

  it('leaves a conversation not started yet to take them when it starts', async () => {
    const {live, agent, sessionScopes} = setup();

    await live.applySettings();

    expect(sessionScopes.sessionOptions).not.toHaveBeenCalled();
    expect(agent.sessions).toEqual([]);
  });
});
