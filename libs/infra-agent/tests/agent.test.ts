import {
  agent as fakeAgentApp,
  RequestError,
  type AgentApp,
  type AnyMessage,
  type AuthStatusResponse,
  type AuthStatusUpdateNotification,
  type SessionUpdate,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import {describe, expect, it} from 'vite-plus/test';
import {connectAgent} from '../src/connect';
import {
  AgentImagesUnsupportedError,
  AgentLoginFailedError,
  AgentLogoutUnsupportedError,
  AgentLoginRequiredError,
  InvalidContextReportError,
  UnknownLoginMethodError,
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
type ContextWay = 'command' | 'request' | 'none' | 'garbled' | 'usage';

// A profile for the in-memory fake agent. Its tools keep the command in `cmd`.
// Its own way to read the context is one of two the agent offers: `/context`,
// which reports it as data in `_fake/context`, or the `_fake/context` request.
class FakeProfile extends AgentProfile {
  readonly id = 'fake';
  readonly name = 'Fake agent';
  /** Not the agent's API key login; its others, in this order. */
  override readonly loginMethods = ['terminal-ok', 'browser', 'terminal-fails'];
  constructor(private readonly contextWay: ContextWay = 'command') {
    super();
  }

  override sessionParams(): Record<string, unknown> {
    return {_meta: {fake: {reportContext: true}}};
  }

  override async readContext(channel: AgentChannel): Promise<unknown> {
    if (this.contextWay === 'none') return null;
    // Mapped wrong: not in tukod's shape.
    if (this.contextWay === 'garbled') return {used: 'lots', size: 200_000};
    // Another way: what the session last said fills it.
    if (this.contextWay === 'usage') {
      const usage = channel.lastUsage();
      return usage && {used: usage.used, size: usage.size};
    }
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

  /**
   * The fake agent runs in memory; its program here is only for its
   * terminal logins. It logs in when its last argument is `ok` and the
   * login says it's for the fake agent, and says no otherwise.
   */
  command(): AgentCommand {
    return {
      command: process.execPath,
      args: [
        '-e',
        "if (process.argv.at(-1) === 'ok' && process.env.LOGIN_FOR === 'fake') process.exit(0); console.log('Opening the browser.'); console.error('Login refused.'); process.exit(3);",
      ],
      env: {...process.env, LOGIN_FOR: 'someone else'},
    };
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
  }>;
  modes: string[];
  configs: string[];
  /** Sessions closed with session/close. */
  closed: string[];
  cancelled: string[];
  /** Each prompt as the agent got it, its parts in order. */
  prompts: unknown[];
  /** The sessions whose context was asked for with the `_fake/context` request. */
  contextRequests: string[];
  /** What the client said it can do when it connected. */
  capabilities?: unknown;
  /** Each login the agent was asked to do itself. */
  authenticated: string[];
  /** How many times the agent was asked to log out. */
  loggedOut: number;
  /** How many times it was asked whether it is logged in. */
  askedLogin: number;
  permissionOutcome?: string;
}

const configOptions = (model = 'opus', fast = false, effort = 'low') => [
  {
    id: 'model',
    name: 'Model',
    category: 'model',
    type: 'select' as const,
    currentValue: model,
    options: [
      {value: 'opus', name: 'Opus'},
      {value: 'sonnet', name: 'Sonnet'},
    ],
  },
  {
    id: 'effort',
    name: 'Effort',
    category: 'thought_level',
    type: 'select' as const,
    currentValue: effort,
    options: [
      {value: 'low', name: 'Low'},
      {value: 'high', name: 'High'},
    ],
  },
  {id: 'fast', name: 'Fast', type: 'boolean' as const, currentValue: fast},
];

/** The modes the fake agent offers, as session/new gives them. */
const modes = {
  currentModeId: 'default',
  availableModes: [
    {id: 'default', name: 'Ask'},
    {id: 'auto', name: 'Auto'},
  ],
};

// Saved answers, shaped like what Claude Code sent in the spike: a message in two
// chunks, a Write tool call built up over several updates, a permission request,
// usage, a plan, and a closing message.
function fakeAgent(
  seen: Seen,
  logout: 'works' | 'refuses' | 'none' = 'works',
  images = true,
  login: string[] | null = null,
): AgentApp {
  let model = 'opus';
  let fast = false;
  let effort = 'low';
  let made = 0;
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
      .onRequest('initialize', ({params}) => {
        seen.capabilities = params.clientCapabilities;
        return {
          protocolVersion: params.protocolVersion,
          agentInfo: {name: 'fake-agent', version: '1.2.3'},
          agentCapabilities: {
            auth: {
              ...(logout !== 'none' && {logout: {}}),
              ...(login !== null && {status: {}}),
            },
            promptCapabilities: {image: images},
          },
          authMethods: [
            {id: 'browser', name: 'Log in', description: 'In the browser'},
            {id: 'api-key', name: 'API key', description: null},
            {
              id: 'terminal-ok',
              name: 'Terminal',
              type: 'terminal' as const,
              args: ['ok'],
              env: {LOGIN_FOR: 'fake'},
            },
            {
              id: 'terminal-fails',
              name: 'Terminal again',
              type: 'terminal' as const,
              args: ['no'],
            },
          ],
        };
      })
      // As Claude Code does: it answers with what it knew, then looks again
      // and tells only when that changed.
      .onRequest('auth/status', ({client}) => {
        seen.askedLogin += 1;
        const [now = 'unknown', next] = login ?? [];
        if (next !== undefined) {
          login?.shift();
          setTimeout(() => {
            void client.notify('auth/status_update', {
              state: next,
            } as AuthStatusUpdateNotification);
          }, 5);
        }
        return {state: now} as AuthStatusResponse;
      })
      .onRequest('logout', () => {
        if (logout === 'refuses') throw new RequestError(-32603, 'Disk full');
        seen.loggedOut += 1;
        return {};
      })
      .onRequest('authenticate', ({params}) => {
        seen.authenticated.push(params.methodId);
        return {};
      })
      .onRequest('session/new', ({params}) => {
        // An agent not logged in refuses to open one at all.
        if (params.cwd === '/locked') {
          throw new RequestError(-32000, 'Authentication required');
        }
        seen.opened.push({
          method: 'session/new',
          cwd: params.cwd,
          meta: params._meta,
          ...(params.additionalDirectories && {
            additionalDirectories: params.additionalDirectories,
          }),
        });
        made += 1;
        return {
          sessionId: `session-${made}`,
          configOptions: configOptions(),
          modes,
        };
      })
      .onRequest('session/close', ({params}) => {
        seen.closed.push(params.sessionId);
        return {};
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
      .onRequest('session/set_mode', ({params}) => {
        seen.modes.push(params.modeId);
        return {};
      })
      .onRequest('session/set_config_option', ({params}) => {
        seen.configs.push(`${params.configId}=${String(params.value)}`);
        if (params.configId === 'model') model = String(params.value);
        if (params.configId === 'fast') fast = params.value === true;
        if (params.configId === 'effort') effort = String(params.value);
        return {configOptions: configOptions(model, fast, effort)};
      })
      .onNotification('session/cancel', ({params}) => {
        seen.cancelled.push(params.sessionId);
      })
      .onRequest('session/prompt', async ({params, client}) => {
        const sessionId = params.sessionId;
        seen.prompts.push(params.prompt);
        // The person's text is the last text part; parts before it are
        // context, and pictures come after it.
        const last = params.prompt.findLast(p => p.type === 'text');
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

async function setup(
  options: {
    contextWay?: ContextWay;
    logout?: 'works' | 'refuses' | 'none';
    images?: boolean;
    /** What it says about its login, in turn; left out, it can't say. */
    login?: string[];
  } = {},
) {
  const pipes = streamPair();
  const seen: Seen = {
    opened: [],
    modes: [],
    configs: [],
    closed: [],
    cancelled: [],
    prompts: [],
    contextRequests: [],
    authenticated: [],
    loggedOut: 0,
    askedLogin: 0,
  };
  fakeAgent(
    seen,
    options.logout,
    options.images,
    options.login ?? null,
  ).connect(pipes.agent);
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
      description: null,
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
        category: 'model',
        value: 'opus',
        choices: [
          {value: 'opus', name: 'Opus', description: null},
          {value: 'sonnet', name: 'Sonnet', description: null},
        ],
      },
      {
        id: 'effort',
        name: 'Effort',
        description: null,
        category: 'thought_level',
        value: 'low',
        choices: [
          {value: 'low', name: 'Low', description: null},
          {value: 'high', name: 'High', description: null},
        ],
      },
      {
        id: 'fast',
        name: 'Fast',
        description: null,
        category: null,
        value: false,
        choices: [],
      },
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

  it('sets the mode, the model and the effort asked for by what the agent calls them, and none it does not offer', async () => {
    const {agent, seen} = await setup();
    await agent.newSession({cwd: '/work'});
    expect(seen.modes).toEqual([]);
    expect(seen.configs).toEqual([]);

    const session = await agent.newSession({
      cwd: '/work',
      mode: 'auto',
      model: 'sonnet',
      effort: 'high',
    });
    await agent.newSession({
      cwd: '/work',
      mode: 'plan',
      model: 'gpt-9',
      effort: 'max',
    });

    expect(seen.modes).toEqual(['auto']);
    expect(seen.configs).toEqual(['model=sonnet', 'effort=high']);
    expect(session.settings.find(s => s.id === 'effort')?.value).toBe('high');
    await agent.close();
  });

  it('changes its mode while it runs, logging it as a setting', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.setMode('auto');

    expect(seen.modes).toEqual(['auto']);
    expect(events.map(e => [e.type, e.data])).toEqual([
      ['setting', {id: 'mode', value: 'auto'}],
    ]);
    await agent.close();
  });

  it('keeps what the session last said fills its context, for the agent profile to read', async () => {
    const {agent} = await setup({contextWay: 'usage'});
    const session = await agent.newSession({cwd: '/work'});
    session.onPermission(() => 'allow');

    expect(await session.readContext()).toBeNull();
    await session.send('Create hello.txt');

    expect(await session.readContext()).toMatchObject({
      used: 1200,
      size: 200000,
    });
    await agent.close();
  });

  it('tells the modes, models and efforts it offers, from a session it opens and closes for that', async () => {
    const {agent, seen} = await setup();

    expect(await agent.options('/work')).toEqual({
      modes: [
        {id: 'default', name: 'Ask'},
        {id: 'auto', name: 'Auto'},
      ],
      models: [
        {id: 'opus', name: 'Opus'},
        {id: 'sonnet', name: 'Sonnet'},
      ],
      efforts: [
        {id: 'low', name: 'Low'},
        {id: 'high', name: 'High'},
      ],
    });
    expect(seen.opened).toEqual([
      {
        method: 'session/new',
        cwd: '/work',
        meta: {fake: {reportContext: true}},
      },
    ]);
    expect(seen.closed).toEqual(['session-1']);
    await agent.close();
  });

  it('closes a session with the agent, and nothing goes wrong if it is closed already or its program is gone', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    await agent.newSession({cwd: '/work'});

    await session.close();
    expect(seen.closed).toEqual(['session-1']);

    await agent.close();
    await session.close();
    expect(seen.closed).toEqual(['session-1']);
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

  it('sends pictures after the text, and logs them with it', async () => {
    const {agent, seen} = await setup();
    expect(agent.canSeeImages).toBe(true);
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};

    await session.send('what is wrong here', {
      context: 'On the board.',
      images: [shot],
    });

    expect(seen.prompts).toEqual([
      [
        {type: 'text', text: 'On the board.'},
        {type: 'text', text: 'what is wrong here'},
        {type: 'image', mimeType: 'image/png', data: 'iVBORw0KGgo='},
      ],
    ]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'what is wrong here', context: 'On the board.', images: [shot]},
    ]);
    await agent.close();
  });

  it('tells the agent where the files sent with the text are, and logs them with it', async () => {
    const {agent, seen} = await setup();
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));
    const files = [
      {name: 'my plan.pdf', path: 'C:\\sent\\s1\\a\\my plan.pdf', size: 3},
      {name: 'b.csv', path: 'C:\\sent\\s1\\b\\b.csv', size: 4},
    ];

    await session.send('check these', {files});

    expect(seen.prompts).toEqual([
      [
        {type: 'text', text: 'check these'},
        {
          type: 'text',
          text: [
            'The person sent these files with this message. Read them where they are:',
            '- C:\\sent\\s1\\a\\my plan.pdf',
            '- C:\\sent\\s1\\b\\b.csv',
          ].join('\n'),
        },
      ],
    ]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'check these', files},
    ]);
    await agent.close();
  });

  it("refuses pictures to an agent that can't see them, sending and logging nothing", async () => {
    const {agent, seen} = await setup({images: false});
    expect(agent.canSeeImages).toBe(false);
    const session = await agent.newSession({cwd: '/work'});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await expect(
      session.send('look', {images: [{mimeType: 'image/png', data: 'AAAA'}]}),
    ).rejects.toThrow(AgentImagesUnsupportedError);
    await session.send('no picture');

    expect(seen.prompts).toEqual([[{type: 'text', text: 'no picture'}]]);
    expect(events.filter(e => e.type === 'prompt').map(e => e.data)).toEqual([
      {text: 'no picture'},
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

  it('turns an authentication error opening a session, or asking what it offers, into AgentLoginRequiredError', async () => {
    const {agent} = await setup();

    await expect(agent.newSession({cwd: '/locked'})).rejects.toStrictEqual(
      new AgentLoginRequiredError('Authentication required'),
    );
    await expect(agent.options('/locked')).rejects.toStrictEqual(
      new AgentLoginRequiredError('Authentication required'),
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

describe('logging in', () => {
  it("offers the agent's logins its profile offers too, in the profile's order, saying it runs terminal ones", async () => {
    const {agent, seen} = await setup();

    expect(agent.logins).toEqual([
      {id: 'terminal-ok', name: 'Terminal', description: null},
      {id: 'browser', name: 'Log in', description: 'In the browser'},
      {id: 'terminal-fails', name: 'Terminal again', description: null},
    ]);
    expect(seen.capabilities).toMatchObject({auth: {terminal: true}});
  });

  it('asks the agent to log in itself for its own kind of login', async () => {
    const {agent, seen} = await setup();

    await agent.login('browser');

    expect(seen.authenticated).toEqual(['browser']);
  });

  it("runs the agent's program for a terminal login, with the login's arguments and environment, and fails as it does", async () => {
    const {agent, seen} = await setup();

    await agent.login('terminal-ok');
    await expect(agent.login('terminal-fails')).rejects.toStrictEqual(
      new AgentLoginFailedError('Opening the browser.\nLogin refused.'),
    );

    expect(seen.authenticated).toEqual([]);
  });

  it("refuses a login the agent doesn't offer, or the profile doesn't", async () => {
    const {agent, seen} = await setup();

    await expect(agent.login('api-key')).rejects.toStrictEqual(
      new UnknownLoginMethodError('api-key'),
    );
    await expect(agent.login('nope')).rejects.toStrictEqual(
      new UnknownLoginMethodError('nope'),
    );
    expect(seen.authenticated).toEqual([]);
  });
});

describe('whether it is logged in', () => {
  it.each([
    ['authenticated', true],
    ['unauthenticated', false],
    ['unknown', null],
  ])('is as the agent says: %s', async (state, expected) => {
    const {agent} = await setup({login: [state]});

    expect(await agent.signedIn()).toBe(expected);
  });

  it('is not known of an agent that says it can not tell, which is not asked', async () => {
    const {agent, seen} = await setup();

    expect(await agent.signedIn()).toBeNull();
    expect(seen.askedLogin).toBe(0);
  });

  it('hears of a login made elsewhere since it last said it was logged out', async () => {
    const {agent} = await setup({
      login: ['unauthenticated', 'unauthenticated', 'authenticated'],
    });

    expect(await agent.signedIn()).toBe(false);
    expect(await agent.signedIn()).toBe(true);
  });
});

describe('logging out', () => {
  it('asks an agent that can to log out', async () => {
    const {agent, seen} = await setup();

    expect(agent.canLogOut).toBe(true);
    await agent.logout();

    expect(seen.loggedOut).toBe(1);
  });

  it('fails as the agent does when it refuses to', async () => {
    const {agent} = await setup({logout: 'refuses'});

    await expect(agent.logout()).rejects.toThrow('Disk full');
  });

  it("doesn't ask an agent that can't", async () => {
    const {agent, seen} = await setup({logout: 'none'});

    expect(agent.canLogOut).toBe(false);
    await expect(agent.logout()).rejects.toStrictEqual(
      new AgentLogoutUnsupportedError(),
    );
    expect(seen.loggedOut).toBe(0);
  });
});

describe('the agent list', () => {
  it('lists the agents tukod can start', () => {
    expect(listAgents()).toEqual([
      {id: 'claude-code', name: 'Claude Code'},
      {id: 'antigravity', name: 'Antigravity'},
    ]);
  });

  it('refuses an agent it does not know', async () => {
    await expect(startAgent('nope')).rejects.toThrow(
      'Unknown agent "nope". Known agents: claude-code, antigravity',
    );
  });
});
