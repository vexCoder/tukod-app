import {spawn} from 'node:child_process';
import {Readable, Writable} from 'node:stream';
import {
  client,
  McpOverAcpProvider,
  ndJsonStream,
  PROTOCOL_VERSION,
  type McpServerRegistration,
  type ForkSessionResponse,
  type NewSessionResponse,
  type ResumeSessionResponse,
  type SessionConfigOption,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import type {AgentProfile} from './profile';
import {createSession, type SessionController} from './session';
import {TOOL_SERVER, toolServer} from './tools';
import type {Agent, AgentCommand, Session, SessionOptions} from './types';

interface Opened {
  agent: Agent;
  /** Tells the agent's exit listeners that it is gone. */
  exited: (code: number | null) => void;
}

async function open(stream: Stream, profile: AgentProfile): Promise<Opened> {
  const sessions = new Map<string, SessionController>();
  const extensions = new Map<string, Set<(params: unknown) => void>>();
  const listen = (method: string, handler: (params: unknown) => void) => {
    const listeners = extensions.get(method) ?? new Set();
    extensions.set(method, listeners);
    listeners.add(handler);
    return () => {
      listeners.delete(handler);
    };
  };
  // Serves each session's tools over this connection (MCP-over-ACP).
  const mcp = new McpOverAcpProvider();
  const toolRegistrations: McpServerRegistration[] = [];
  const app = client({name: 'tukod'})
    .onRequest('mcp/message', mcp.handleRequest)
    .onRequest('session/request_permission', ({params}) => {
      const session = sessions.get(params.sessionId);
      return session
        ? session.handlePermission(params)
        : {outcome: {outcome: 'cancelled' as const}};
    })
    .onNotification('session/update', ({params}) => {
      sessions.get(params.sessionId)?.handleUpdate(params.update);
    })
    // The agent's own notifications, past ACP's, go to whoever listens.
    .onNotification('*', ({method, params}) => {
      for (const listener of extensions.get(method) ?? []) listener(params);
    });

  const connection = app.connect(stream);
  const peer = connection.agent;
  const initialized = await peer.request('initialize', {
    protocolVersion: PROTOCOL_VERSION,
    // File and terminal requests aren't handled yet, so neither is offered.
    clientCapabilities: {
      fs: {readTextFile: false, writeTextFile: false},
      terminal: false,
    },
    clientInfo: {name: 'tukod', version: '0.0.0'},
  });

  const exitListeners = new Set<(code: number | null) => void>();
  let hasExited = false;
  const exited = (code: number | null) => {
    if (hasExited) return;
    hasExited = true;
    for (const listener of exitListeners) listener(code);
  };
  void connection.closed.then(() => exited(null));

  /** Starts a new session, resumes one, or forks one into a new one. */
  async function openSession(
    from:
      | {how: 'new'}
      | {how: 'resume'; id: string}
      | {how: 'fork'; id: string},
    {
      cwd,
      additionalDirectories = [],
      settings = {},
      mode,
      systemPrompt,
      mcpServers = [],
      tools = [],
      canUseTool,
    }: SessionOptions,
  ): Promise<Session> {
    let owner = from.how === 'resume' ? from.id : null;
    const registration =
      tools.length === 0
        ? null
        : mcp.registerServer(peer, {
            name: TOOL_SERVER,
            handler: toolServer(tools).handler,
            // Only this session's work may run its tools.
            admit: request => {
              if (request.method !== 'tools/call') return;
              if (request.requireSession() !== owner) request.rejectSession();
            },
          });
    if (registration) toolRegistrations.push(registration);
    const servers = registration
      ? [...mcpServers, registration.declaration]
      : mcpServers;

    const meta = profile.sessionMeta();
    let sessionId: string;
    let configOptions: SessionConfigOption[];
    const prompt = systemPrompt && {
      systemPrompt: {
        mode: systemPrompt.mode,
        content: [{type: 'text' as const, text: systemPrompt.text}],
      },
    };
    if (from.how === 'new') {
      const created = (await peer.request('session/new', {
        ...(meta && {_meta: meta}),
        cwd,
        ...(additionalDirectories.length > 0 && {additionalDirectories}),
        mcpServers: servers,
        ...prompt,
      })) as NewSessionResponse;
      sessionId = created.sessionId;
      configOptions = created.configOptions ?? [];
    } else if (from.how === 'fork') {
      const forked = (await peer.request('session/fork', {
        ...(meta && {_meta: meta}),
        sessionId: from.id,
        cwd,
        ...(additionalDirectories.length > 0 && {additionalDirectories}),
        mcpServers: servers,
        ...prompt,
      })) as ForkSessionResponse;
      sessionId = forked.sessionId;
      configOptions = forked.configOptions ?? [];
    } else {
      const resumed = (await peer.request('session/resume', {
        ...(meta && {_meta: meta}),
        sessionId: from.id,
        cwd,
        ...(additionalDirectories.length > 0 && {additionalDirectories}),
        mcpServers: servers,
      })) as ResumeSessionResponse;
      sessionId = from.id;
      configOptions = resumed.configOptions ?? [];
    }
    owner = sessionId;

    const controller = createSession(
      peer,
      sessionId,
      configOptions,
      call => profile.commandOf(call),
      new Set(tools.map(tool => profile.toolNameOf(TOOL_SERVER, tool.name))),
      {listen, readContext: channel => profile.readContext(channel)},
    );
    sessions.set(sessionId, controller);
    if (canUseTool) controller.session.onPermission(canUseTool);

    if (mode !== undefined) await controller.setMode(mode);
    for (const [id, value] of Object.entries(settings))
      await controller.session.set(id, value);
    return controller.session;
  }

  const agent: Agent = {
    info: {
      name: initialized.agentInfo?.name ?? 'unknown',
      version: initialized.agentInfo?.version ?? 'unknown',
    },

    newSession: options => openSession({how: 'new'}, options),
    resumeSession: (id, options) => openSession({how: 'resume', id}, options),
    forkSession: (id, options) => openSession({how: 'fork', id}, options),

    onExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },

    async close() {
      await Promise.all(toolRegistrations.map(r => r.dispose()));
      connection.close();
    },
  };
  return {agent, exited};
}

/** Connects to an agent over an existing ACP stream. */
export async function connectAgent(
  stream: Stream,
  profile: AgentProfile,
): Promise<Agent> {
  return (await open(stream, profile)).agent;
}

/** Starts an agent program and connects to it over its stdin and stdout. */
export async function startProcess(
  command: AgentCommand,
  profile: AgentProfile,
): Promise<Agent> {
  const child = spawn(command.command, command.args ?? [], {
    cwd: command.cwd,
    env: command.env ?? process.env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  child.stderr.setEncoding('utf8');
  child.stderr.on('data', (text: string) => command.onStderr?.(text));

  let exit: {code: number | null; signal: string | null} | null = null;
  const exitedEarly = new Promise<void>(resolve =>
    child.once('exit', (code, signal) => {
      exit = {code, signal};
      resolve();
    }),
  );
  const spawnFailed = new Promise<never>((_, reject) =>
    child.once('error', reject),
  );
  spawnFailed.catch(() => {});

  const stream = ndJsonStream(
    Writable.toWeb(child.stdin) as WritableStream<Uint8Array>,
    Readable.toWeb(child.stdout) as ReadableStream<Uint8Array>,
  );

  let opened: Opened;
  try {
    opened = await Promise.race([
      open(stream, profile),
      spawnFailed,
      exitedEarly.then(() => Promise.reject(new Error('exited'))),
    ]);
  } catch (error) {
    // The connection can fail a moment before the exit event arrives.
    await Promise.race([exitedEarly, new Promise(r => setTimeout(r, 1000))]);
    child.kill();
    const early = exit as {code: number | null; signal: string | null} | null;
    if (early) {
      throw new Error(
        `Agent exited before it was ready (code ${early.code}, signal ${early.signal})`,
      );
    }
    throw error;
  }

  child.once('exit', code => opened.exited(code));
  return {
    ...opened.agent,
    info: opened.agent.info,
    async close() {
      await opened.agent.close();
      child.kill();
    },
  };
}
