import {
  agent as fakeAgentApp,
  RequestError,
  type AgentApp,
  type AnyMessage,
  type SessionUpdate,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import {describe, expect, it} from 'vite-plus/test';
import {connectAgent} from '../src/connect';
import {
  AgentLoginRequiredError,
  InvalidContextReportError,
  listAgents,
  startAgent,
  type PermissionRequest,
  type SessionEvent,
  type ToolCall,
} from '../src/index';
import {AgentProfile} from '../src/profile';
import type {ContextReport} from '../src/context-report';
import type {AgentChannel, AgentCommand} from '../src/types';

const FILE = '/work/hello.txt';

/** What the fake agent's `/context` reports, as data. */
const CONTEXT: ContextReport = {
  model: 'fake-model',
  used: 30_000,
  size: 200_000,
  rows: [
    {name: 'System prompt', tokens: 5_000, kind: 'used'},
    {name: 'Messages', tokens: 25_000, kind: 'used'},
    {name: 'Free space', tokens: 170_000, kind: 'free'},
  ],
  details: [
    {
      name: 'Memory files',
      items: [{name: '/work/AGENTS.md', tokens: 300, from: 'Project'}],
    },
  ],
};

/** How a fake profile reads the context: as Claude Code does, by asking, or not at all. */
type ContextWay = 'command' | 'request' | 'none' | 'garbled';

// A profile for the in-memory fake agent. Its tools keep the command in `cmd`.
// Its own way to read the context is one of two the agent offers: `/context`,
// which reports it as data in `_fake/context`, or the `_fake/context` request.
class FakeProfile extends AgentProfile {
  readonly id = 'fake';
  readonly name = 'Fake agent';
  constructor(private readonly contextWay: ContextWay = 'command') {
    super();
  }

  override sessionMeta(): Record<string, unknown> {
    return {fake: {reportContext: true}};
  }

  override async readContext(channel: AgentChannel): Promise<unknown> {
    if (this.contextWay === 'none') return null;
    // Mapped wrong: not in tukod's shape.
    if (this.contextWay === 'garbled') return {used: 'lots', size: 200_000};
    if (this.contextWay === 'request') {
      return (await channel.request('_fake/context', {
        sessionId: channel.sessionId,
      })) as ContextReport;
    }
    let usage: ContextReport | null = null;
    const stop = channel.listen('_fake/context', params => {
      const report = params as {sessionId: string; usage?: ContextReport};
      if (report.sessionId === channel.sessionId && report.usage) {
        usage = report.usage;
      }
    });
    try {
      await channel.quietPrompt('/context');
    } finally {
      stop();
    }
    return usage;
  }

  command(): AgentCommand {
    throw new Error('The fake agent runs in memory');
  }

  override commandOf(call: {title: string; input: unknown}): string | null {
    const input = call.input as {cmd?: unknown} | null;
    return typeof input?.cmd === 'string' ? input.cmd : super.commandOf(call);
  }
}

// Two in-memory pipes, so the client and the fake agent talk without a process.
function streamPair(): {client: Stream; agent: Stream} {
  const toAgent = new TransformStream<AnyMessage, AnyMessage>();
  const toClient = new TransformStream<AnyMessage, AnyMessage>();
  return {
    client: {writable: toAgent.writable, readable: toClient.readable},
    agent: {writable: toClient.writable, readable: toAgent.readable},
  };
}

interface Seen {
  /** What each session/new and session/resume asked for, in order. */
  opened: Array<{
    method: string;
    cwd: string;
    additionalDirectories?: string[];
    meta?: unknown;
    /** For a fork: the session it came from. */
    from?: string;
  }>;
  modes: string[];
  configs: string[];
  cancelled: string[];
  /** Each prompt as the agent got it, its parts in order. */
  prompts: unknown[];
  /** The sessions whose context was asked for with the `_fake/context` request. */
  contextRequests: string[];
  permissionOutcome?: string;
}

const configOptions = (model = 'opus', fast = false) => [
  {
    id: 'model',
    name: 'Model',
    type: 'select' as const,
    currentValue: model,
    options: [
      {value: 'opus', name: 'Opus'},
      {value: 'sonnet', name: 'Sonnet'},
    ],
  },
  {id: 'fast', name: 'Fast', type: 'boolean' as const, currentValue: fast},
];

// Saved answers, shaped like what Claude Code sent in the spike: a message in two
// chunks, a Write tool call built up over several updates, a permission request,
// usage, a plan, and a closing message.
function fakeAgent(seen: Seen): AgentApp {
  let model = 'opus';
  let fast = false;
  return (
    fakeAgentApp({name: 'fake-agent'})
      // Another agent's own way: a request that answers with the context.
      .onRequest(
        '_fake/context',
        (params: unknown) => params as {sessionId: string},
        ({params}) => {
          seen.contextRequests.push(params.sessionId);
          return CONTEXT;
        },
      )
      .onRequest('initialize', ({params}) => ({
        protocolVersion: params.protocolVersion,
        agentInfo: {name: 'fake-agent', version: '1.2.3'},
      }))
      .onRequest('session/new', ({params}) => {
        seen.opened.push({
          method: 'session/new',
          cwd: params.cwd,
          meta: params._meta,
          ...(params.additionalDirectories && {
            additionalDirectories: params.additionalDirectories,
          }),
        });
        return {sessionId: 'session-1', configOptions: configOptions()};
      })
      .onRequest('session/resume', ({params}) => {
        seen.opened.push({
          method: 'session/resume',
          cwd: params.cwd,
          meta: params._meta,
          ...(params.additionalDirectories && {
            additionalDirectories: params.additionalDirectories,
          }),
        });
        return {configOptions: configOptions()};
      })
      .onRequest('session/fork', ({params}) => {
        seen.opened.push({
          method: 'session/fork',
          cwd: params.cwd,
          meta: params._meta,
          from: params.sessionId,
          ...(params.additionalDirectories && {
            additionalDirectories: params.additionalDirectories,
          }),
        });
        return {sessionId: 'session-2', configOptions: configOptions()};
      })
      .onRequest('session/set_mode', ({params}) => {
        seen.modes.push(params.modeId);
        return {};
      })
      .onRequest('session/set_config_option', ({params}) => {
        seen.configs.push(`${params.configId}=${String(params.value)}`);
        if (params.configId === 'model') model = String(params.value);
        if (params.configId === 'fast') fast = params.value === true;
        return {configOptions: configOptions(model, fast)};
      })
      .onNotification('session/cancel', ({params}) => {
        seen.cancelled.push(params.sessionId);
      })
      .onRequest('session/prompt', async ({params, client}) => {
        const sessionId = params.sessionId;
        seen.prompts.push(params.prompt);
        // The person's text is the last part; parts before it are context.
        const last = params.prompt.at(-1);
        const text = last?.type === 'text' ? last.text : '';
        if (text === 'login')
          throw new RequestError(-32000, 'Authentication required');

        const update = (u: SessionUpdate) =>
          client.notify('session/update', {sessionId, update: u});

        if (text === '/context') {
          // It shows the breakdown as words, and reports it as data.
          await update({
            sessionUpdate: 'agent_message_chunk',
            content: {
              type: 'text',
              text: '## Context Usage | Messages | 25k |',
            },
          });
          await client.notify('_fake/context', {sessionId, note: 'not this'});
          await client.notify('_fake/context', {
            sessionId: 'another-session',
            usage: {...CONTEXT, used: 1},
          });
          await client.notify('_fake/context', {sessionId, usage: CONTEXT});
          return {stopReason: 'end_turn'};
        }

        if (text === 'think') {
          for (const part of ['Hmm, ', 'the file is new.']) {
            await update({
              sessionUpdate: 'agent_thought_chunk',
              content: {type: 'text', text: part},
            });
          }
          await update({
            sessionUpdate: 'agent_message_chunk',
            content: {type: 'text', text: 'Creating it.'},
          });
          return {stopReason: 'end_turn'};
        }

        if (text === 'run') {
          await update({
            sessionUpdate: 'tool_call',
            toolCallId: 'call-2',
            title: 'List files',
            kind: 'execute',
            status: 'completed',
            rawInput: {cmd: 'ls -la'},
          });
          await update({
            sessionUpdate: 'tool_call',
            toolCallId: 'call-3',
            title: 'Show version',
            kind: 'execute',
            status: 'completed',
            rawInput: {},
          });
          return {stopReason: 'end_turn'};
        }

        await update({
          sessionUpdate: 'agent_message_chunk',
          content: {type: 'text', text: 'Writing '},
        });
        await update({
          sessionUpdate: 'agent_message_chunk',
          content: {type: 'text', text: 'hello.txt'},
        });
        await update({
          sessionUpdate: 'tool_call',
          toolCallId: 'call-1',
          name: 'Write',
          title: 'Preparing file…',
          kind: 'edit',
          status: 'pending',
        });
        await update({
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call-1',
          title: 'Write hello.txt',
          rawInput: {file_path: FILE, content: 'hi'},
          locations: [{path: FILE}],
          content: [{type: 'diff', path: FILE, oldText: null, newText: 'hi'}],
        });
        const permission = await client.request('session/request_permission', {
          sessionId,
          toolCall: {toolCallId: 'call-1'},
          options: [
            {optionId: 'yes', name: 'Allow', kind: 'allow_once'},
            {optionId: 'always', name: 'Always allow', kind: 'allow_always'},
            {optionId: 'no', name: 'Reject', kind: 'reject_once'},
          ],
        });
        seen.permissionOutcome =
          permission.outcome.outcome === 'selected'
            ? permission.outcome.optionId
            : 'cancelled';
        if (permission.outcome.outcome === 'cancelled')
          return {stopReason: 'cancelled'};

        const allowed = permission.outcome.optionId === 'yes';
        await update({
          sessionUpdate: 'tool_call_update',
          toolCallId: 'call-1',
          status: allowed ? 'completed' : 'failed',
          content: [
            {
              type: 'content',
              content: {type: 'text', text: allowed ? 'Created' : 'Denied'},
            },
          ],
        });
        await update({
          sessionUpdate: 'usage_update',
          used: 1200,
          size: 200000,
          cost: {amount: 0.02, currency: 'USD'},
        });
        await update({
          sessionUpdate: 'plan',
          entries: [
            {content: 'Write hello.txt', priority: 'high', status: 'completed'},
          ],
        });
        await update({
          sessionUpdate: 'agent_message_chunk',
          content: {type: 'text', text: 'Done.'},
        });
        return {stopReason: 'end_turn'};
      })
  );
}

async function setup(options: {contextWay?: ContextWay} = {}) {
  const pipes = streamPair();
  const seen: Seen = {
    opened: [],
    modes: [],
    configs: [],
    cancelled: [],
    prompts: [],
    contextRequests: [],
  };
  fakeAgent(seen).connect(pipes.agent);
  const agent = await connectAgent(
    pipes.client,
    new FakeProfile(options.contextWay ?? 'command'),
  );
  return {agent, seen};
}

describe('a session’s context', () => {
  it('reads what fills it, quietly: only its rows are logged, as a context event', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    const streamed: string[] = [];
    session.onEvent(event => events.push(event));
    session.onChunk(chunk => streamed.push(chunk.text));

    const usage = await session.readContext();

    expect(usage).toEqual(CONTEXT);
    expect(seen.prompts).toEqual([[{type: 'text', text: '/context'}]]);
    expect(events.map(e => e.type)).toEqual(['context']);
    expect(events[0]?.data).toEqual(CONTEXT);
    expect(streamed).toEqual([]);
    await agent.close();
  });

  it('streams and logs the next turn as ever, once read', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    await session.readContext();
    const events: SessionEvent[] = [];
    const streamed: string[] = [];
    session.onEvent(event => events.push(event));
    session.onChunk(chunk => streamed.push(chunk.text));

    await session.send('think');

    expect(events.map(e => e.type)).toEqual([
      'prompt',
      'thought',
      'message',
      'stop',
    ]);
    expect(streamed).toEqual(['Hmm, ', 'the file is new.', 'Creating it.']);
    await agent.close();
  });

  it('opens sessions with what the profile asks for in _meta', async () => {
    const {agent, seen} = await setup();

    await agent.newSession({cwd: '/work'});
    await agent.resumeSession('session-1', {cwd: '/work'});

    expect(seen.opened.map(o => o.meta)).toEqual([
      {fake: {reportContext: true}},
      {fake: {reportContext: true}},
    ]);
    await agent.close();
  });

  it('reads it however the profile does, like with an extension request', async () => {
    const {agent, seen} = await setup({contextWay: 'request'});
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    expect(await session.readContext()).toEqual(CONTEXT);

    expect(seen.contextRequests).toEqual(['session-1']);
    expect(seen.prompts).toEqual([]);
    expect(events.map(e => [e.type, e.data])).toEqual([['context', CONTEXT]]);
    await agent.close();
  });

  it('refuses a report not in tukod’s shape, saying why, and logs nothing', async () => {
    const {agent} = await setup({contextWay: 'garbled'});
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await expect(session.readContext()).rejects.toThrow(
      InvalidContextReportError,
    );
    expect(events).toEqual([]);
    await agent.close();
  });

  it('is null from an agent that can’t say, which is never asked, and logs nothing', async () => {
    const {agent, seen} = await setup({contextWay: 'none'});
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    expect(await session.readContext()).toBeNull();
    expect(seen.prompts).toEqual([]);
    expect(seen.contextRequests).toEqual([]);
    expect(events).toEqual([]);
    await agent.close();
  });
});

describe('infra-agent', () => {
  it('reports who the agent is', async () => {
    const {agent} = await setup();
    expect(agent.info).toEqual({name: 'fake-agent', version: '1.2.3'});
    await agent.close();
  });

  it('joins message chunks into whole messages', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const messages: string[] = [];
    session.onMessage(text => messages.push(text));
    session.onPermission(() => 'allow');

    const stopReason = await session.send('Create hello.txt');

    expect(stopReason).toBe('end_turn');
    expect(messages).toEqual(['Writing hello.txt', 'Done.']);
    await agent.close();
  });

  it('assembles a tool call from its updates', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const calls: ToolCall[] = [];
    session.onToolCall(call => calls.push(call));
    session.onPermission(() => 'allow');

    await session.send('Create hello.txt');

    expect(calls.map(c => c.status)).toEqual([
      'pending',
      'pending',
      'completed',
    ]);
    expect(calls.at(-1)).toEqual({
      id: 'call-1',
      name: 'Write',
      kind: 'edit',
      title: 'Write hello.txt',
      status: 'completed',
      files: [FILE],
      changes: [{path: FILE, oldText: null, newText: 'hi'}],
      command: null,
      output: 'Created',
      input: {file_path: FILE, content: 'hi'},
      rawOutput: null,
    });
    await agent.close();
  });

  it('asks permission with the assembled tool call, and a rejection sticks', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const requests: PermissionRequest[] = [];
    let last: ToolCall | undefined;
    session.onToolCall(call => (last = call));
    session.onPermission(request => {
      requests.push(request);
      return 'reject';
    });

    await session.send('Create hello.txt');

    expect(requests).toHaveLength(1);
    expect(requests[0]?.toolCall.changes).toEqual([
      {path: FILE, oldText: null, newText: 'hi'},
    ]);
    expect(seen.permissionOutcome).toBe('no');
    expect(last?.status).toBe('failed');
    await agent.close();
  });

  it('rejects when no permission handler is set', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});

    await session.send('Create hello.txt');

    expect(seen.permissionOutcome).toBe('no');
    await agent.close();
  });

  it('stop cancels the turn and answers a waiting permission request as cancelled', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    let asked!: () => void;
    const permissionAsked = new Promise<void>(resolve => (asked = resolve));
    session.onPermission(() => {
      asked();
      return new Promise(() => {}); // a human who never answers
    });

    const turn = session.send('Create hello.txt');
    await permissionAsked;
    await session.stop();

    expect(await turn).toBe('cancelled');
    expect(seen.cancelled).toEqual(['session-1']);
    expect(seen.permissionOutcome).toBe('cancelled');
    await agent.close();
  });

  it('reports usage and the plan', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const usage: unknown[] = [];
    const plans: unknown[] = [];
    session.onUsage(u => usage.push(u));
    session.onPlan(p => plans.push(p));
    session.onPermission(() => 'allow');

    await session.send('Create hello.txt');

    expect(usage).toEqual([
      {used: 1200, size: 200000, cost: {amount: 0.02, currency: 'USD'}},
    ]);
    expect(plans).toEqual([
      [{content: 'Write hello.txt', priority: 'high', status: 'completed'}],
    ]);
    await agent.close();
  });

  it('lists the agent settings and changes one', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});

    expect(session.settings).toEqual([
      {
        id: 'model',
        name: 'Model',
        description: null,
        value: 'opus',
        choices: [
          {value: 'opus', name: 'Opus', description: null},
          {value: 'sonnet', name: 'Sonnet', description: null},
        ],
      },
      {id: 'fast', name: 'Fast', description: null, value: false, choices: []},
    ]);

    await session.set('model', 'sonnet');

    expect(seen.configs).toEqual(['model=sonnet']);
    expect(session.settings.find(s => s.id === 'model')?.value).toBe('sonnet');
    await agent.close();
  });

  it('reads commands through the agent profile, falling back to the title', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const commands = new Map<string, string | null>();
    session.onToolCall(call => commands.set(call.id, call.command));

    await session.send('run');

    expect(Object.fromEntries(commands)).toEqual({
      'call-2': 'ls -la',
      'call-3': 'Show version',
    });
    await agent.close();
  });

  it('opens a session in its folder, with the other folders it may work in', async () => {
    const {agent, seen} = await setup();

    await agent.newSession({cwd: '/work'});
    await agent.newSession({
      cwd: '/work',
      additionalDirectories: ['/docs', '/shared'],
    });
    await agent.resumeSession('session-1', {
      cwd: '/work',
      additionalDirectories: ['/docs'],
    });
    await agent.resumeSession('session-1', {cwd: '/work'});

    // Each also carries the profile's _meta, as the test for it checks.
    const meta = {fake: {reportContext: true}};
    expect(seen.opened).toEqual([
      {method: 'session/new', cwd: '/work', meta},
      {
        method: 'session/new',
        cwd: '/work',
        additionalDirectories: ['/docs', '/shared'],
        meta,
      },
      {
        method: 'session/resume',
        cwd: '/work',
        additionalDirectories: ['/docs'],
        meta,
      },
      {method: 'session/resume', cwd: '/work', meta},
    ]);
    await agent.close();
  });

  it('forks a session into a new one in another folder, with its own mode', async () => {
    const {agent, seen} = await setup();
    const source = await agent.newSession({cwd: '/work/combined'});

    const fork = await agent.forkSession(source.id, {
      cwd: '/work/W2',
      additionalDirectories: ['/work/combined'],
      mode: 'plan',
    });

    expect(fork.id).toBe('session-2');
    expect(seen.opened.at(-1)).toEqual({
      method: 'session/fork',
      cwd: '/work/W2',
      meta: {fake: {reportContext: true}},
      from: 'session-1',
      additionalDirectories: ['/work/combined'],
    });
    expect(seen.modes).toEqual(['plan']);
    await agent.close();
  });

  it('sets the mode asked for and the settings when a session opens, and no mode when none is asked for', async () => {
    const {agent, seen} = await setup();
    await agent.newSession({cwd: '/work'});
    expect(seen.modes).toEqual([]);
    const session = await agent.newSession({
      cwd: '/work',
      mode: 'auto',
      settings: {fast: true},
    });

    expect(seen.modes).toEqual(['auto']);
    expect(seen.configs).toEqual(['fast=true']);
    expect(session.settings.find(s => s.id === 'fast')?.value).toBe(true);
    await agent.close();
  });

  it('logs the whole turn as events, in order, with chunks merged', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));
    session.onPermission(() => 'allow');

    await session.send('Create hello.txt');

    expect(events.map(e => e.type)).toEqual([
      'prompt',
      'message',
      'tool_call',
      'tool_update',
      'permission',
      'tool_update',
      'usage',
      'plan',
      'message',
      'stop',
    ]);
    expect(events[0]).toEqual({
      type: 'prompt',
      at: expect.any(Date),
      data: {text: 'Create hello.txt'},
    });
    expect(events[1]?.data).toEqual({
      text: 'Writing hello.txt',
      messageId: null,
    });
    expect(events[4]?.data).toMatchObject({
      toolCallId: 'call-1',
      decision: 'allow',
    });
    expect(events.at(-1)?.data).toEqual({stopReason: 'end_turn'});
    await agent.close();
  });

  it('keeps agent updates in the log exactly as they were sent', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));
    session.onPermission(() => 'allow');

    await session.send('Create hello.txt');

    expect(events.find(e => e.type === 'tool_call')?.data).toEqual({
      sessionUpdate: 'tool_call',
      toolCallId: 'call-1',
      name: 'Write',
      title: 'Preparing file…',
      kind: 'edit',
      status: 'pending',
    });
    await agent.close();
  });

  it('streams each chunk as it comes, after the log has the piece it ended', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const heard: string[] = [];
    session.onEvent(event => {
      if (event.type === 'message' || event.type === 'thought') {
        heard.push(`${event.type}: ${event.data.text}`);
      }
    });
    session.onChunk(chunk => heard.push(`${chunk.kind} chunk: ${chunk.text}`));

    await session.send('think');

    expect(heard).toEqual([
      'thought chunk: Hmm, ',
      'thought chunk: the file is new.',
      'thought: Hmm, the file is new.',
      'message chunk: Creating it.',
      'message: Creating it.',
    ]);
    await agent.close();
  });

  it('merges thought chunks into one thought', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('think');

    expect(events.map(e => [e.type, e.data])).toEqual([
      ['prompt', {text: 'think'}],
      ['thought', {text: 'Hmm, the file is new.', messageId: null}],
      ['message', {text: 'Creating it.', messageId: null}],
      ['stop', {stopReason: 'end_turn'}],
    ]);
    await agent.close();
  });

  it('sends a context before the text, as a part of its own, and logs it apart', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('think', {
      context: "The person is looking at TUK-3's board.",
    });
    await session.send('think');

    expect(seen.prompts).toEqual([
      [
        {type: 'text', text: "The person is looking at TUK-3's board."},
        {type: 'text', text: 'think'},
      ],
      [{type: 'text', text: 'think'}],
    ]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'think', context: "The person is looking at TUK-3's board."},
      {text: 'think'},
    ]);
    await agent.close();
  });

  it('logs a stop as a cancel, and the waiting permission as cancelled', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));
    let asked!: () => void;
    const permissionAsked = new Promise<void>(resolve => (asked = resolve));
    session.onPermission(() => {
      asked();
      return new Promise(() => {});
    });

    const turn = session.send('Create hello.txt');
    await permissionAsked;
    await session.stop();
    await turn;

    expect(events.map(e => e.type).slice(-3)).toEqual([
      'cancel',
      'permission',
      'stop',
    ]);
    expect(events.find(e => e.type === 'permission')?.data).toMatchObject({
      decision: 'cancelled',
    });
    expect(events.at(-1)?.data).toEqual({stopReason: 'cancelled'});
    await agent.close();
  });

  it('logs setting changes we make', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.set('model', 'sonnet');

    expect(events.map(e => [e.type, e.data])).toEqual([
      ['setting', {id: 'model', value: 'sonnet'}],
    ]);
    await agent.close();
  });

  it('turns an authentication error into AgentLoginRequiredError', async () => {
    const {agent} = await setup();
    const session = await agent.newSession({cwd: '/work'});

    await expect(session.send('login')).rejects.toBeInstanceOf(
      AgentLoginRequiredError,
    );
    await agent.close();
  });

  it('fails clearly when the agent program exits before it is ready', async () => {
    class ExitingProfile extends AgentProfile {
      readonly id = 'exiting';
      readonly name = 'Exits at once';
      command(): AgentCommand {
        return {command: process.execPath, args: ['-e', 'process.exit(3)']};
      }
    }

    await expect(new ExitingProfile().start()).rejects.toThrow(
      'exited before it was ready (code 3',
    );
  });
});

describe('the agent list', () => {
  it('lists the agents tukod can start, with the modes, models and efforts each takes', () => {
    expect(listAgents()).toEqual([
      {
        id: 'claude-code',
        name: 'Claude Code',
        modes: [
          {id: 'default', name: 'Ask'},
          {id: 'auto', name: 'Auto'},
          {id: 'plan', name: 'Plan'},
          {id: 'acceptEdits', name: 'Accept edits'},
          {id: 'dontAsk', name: "Don't ask"},
          {id: 'bypassPermissions', name: 'Bypass permissions'},
        ],
        models: [
          {id: 'opus', name: 'Opus'},
          {id: 'sonnet', name: 'Sonnet'},
          {id: 'haiku', name: 'Haiku'},
        ],
        efforts: [
          {id: 'low', name: 'Low'},
          {id: 'medium', name: 'Medium'},
          {id: 'high', name: 'High'},
        ],
      },
    ]);
  });

  it('refuses an agent it does not know', async () => {
    await expect(startAgent('nope')).rejects.toThrow(
      'Unknown agent "nope". Known agents: claude-code',
    );
  });
});
