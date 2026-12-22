import {spawn} from 'node:child_process';
import {Readable, Writable} from 'node:stream';
import {
  client,
  McpOverAcpProvider,
  ndJsonStream,
  PROTOCOL_VERSION,
  RequestError,
  type McpServerRegistration,
  type NewSessionResponse,
  type ResumeSessionResponse,
  type SessionConfigOption,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import type {McpServerAdapter} from '@agentclientprotocol/sdk/experimental/mcp-server';
import type {AgentProfile} from './profile';
import {runLogin} from './login';
import {createSession, type SessionController} from './session';
import {TOOL_SERVER, toolServer} from './tools';
import {toSettings} from './settings';
import {
  AgentLoginRequiredError,
  AgentLogoutUnsupportedError,
  UnknownLoginMethodError,
  type Agent,
  type AgentChoice,
  type AgentCommand,
  type LoginMethod,
  type Session,
  type SessionOptions,
} from './types';

/** ACP's error for an agent that needs its login first. */
const AUTH_REQUIRED = -32000;

/** An agent that refuses for want of its login says so as tukod's error. */
function loginRefused(error: unknown): never {
  if (error instanceof RequestError && error.code === AUTH_REQUIRED) {
    throw new AgentLoginRequiredError(error.message);
  }
  throw error;
}

/** The modes a session can run in, as the agent says when it opens. */
function modesOf(opened: {
  modes?: {availableModes: Array<{id: string; name: string}>} | null;
}): AgentChoice[] {
  return (opened.modes?.availableModes ?? []).map(({id, name}) => ({id, name}));
}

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
  const toolServers: Array<{
    server: McpServerAdapter;
    registration: McpServerRegistration;
  }> = [];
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
    // Logins that run the agent's own program are: tukod runs them.
    clientCapabilities: {
      fs: {readTextFile: false, writeTextFile: false},
      terminal: false,
      auth: {terminal: true},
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

  /** Starts a new session, or picks up one the agent ran before. */
  async function openSession(
    from: {how: 'new'} | {how: 'resume'; id: string},
    options: SessionOptions,
  ): Promise<Session> {
    const {
      cwd,
      additionalDirectories = [],
      mcpServers = [],
      tools = [],
      canUseTool,
    } = options;
    let owner = from.how === 'resume' ? from.id : null;
    const server = tools.length === 0 ? null : toolServer(tools);
    const registration =
      server === null
        ? null
        : mcp.registerServer(peer, {
            name: TOOL_SERVER,
            handler: server.handler,
            // Only this session's work may run its tools.
            admit: request => {
              if (request.method !== 'tools/call') return;
              if (request.requireSession() !== owner) request.rejectSession();
            },
          });
    if (server && registration) toolServers.push({server, registration});
    const servers = registration
      ? [...mcpServers, registration.declaration]
      : mcpServers;

    const params = {
      ...profile.sessionParams(options, from.how),
      cwd,
      ...(additionalDirectories.length > 0 && {additionalDirectories}),
      mcpServers: servers,
    };
    let sessionId: string;
    let configOptions: SessionConfigOption[];
    let modes: AgentChoice[];
    if (from.how === 'new') {
      const created = (await peer
        .request('session/new', params)
        .catch(loginRefused)) as NewSessionResponse;
      sessionId = created.sessionId;
      configOptions = created.configOptions ?? [];
      modes = modesOf(created);
    } else {
      const resumed = (await peer
        .request('session/resume', {...params, sessionId: from.id})
        .catch(loginRefused)) as ResumeSessionResponse;
      sessionId = from.id;
      configOptions = resumed.configOptions ?? [];
      modes = modesOf(resumed);
    }
    owner = sessionId;

    const controller = createSession(
      peer,
      sessionId,
      configOptions,
      call => profile.commandOf(call),
      new Set(tools.map(tool => profile.toolNameOf(TOOL_SERVER, tool.name))),
      {
        listen,
        readContext: channel => profile.readContext(channel),
        canSeeImages,
      },
    );
    sessions.set(sessionId, controller);
    if (canUseTool) controller.session.onPermission(canUseTool);

    // Each only if the agent offers it, by what it calls it.
    const {mode, model, effort} = options;
    if (mode !== undefined && modes.some(m => m.id === mode)) {
      await controller.setMode(mode);
    }
    for (const [category, value] of [
      ['model', model],
      ['thought_level', effort],
    ] as const) {
      if (value === undefined) continue;
      const setting = controller.session.settings.find(
        s => s.category === category,
      );
      if (setting?.choices.some(c => c.value === value)) {
        await controller.session.set(setting.id, value);
      }
    }
    return controller.session;
  }

  // The logins it offers that its profile offers too, in the profile's order.
  const offered = initialized.authMethods ?? [];
  const allowed = profile.loginMethods;
  const logins = (
    allowed === null
      ? offered
      : allowed.flatMap(id => offered.filter(m => m.id === id))
  ).map(({id, name, description}): LoginMethod => ({
    id,
    name,
    description: description ?? null,
  }));

  // ACP's own way for an agent to say who it is logged in as.
  const saysLogin = Boolean(initialized.agentCapabilities?.auth?.status);
  let login: LoginState | null = null;
  const loginChanged = new Set<() => void>();
  listen('auth/status_update', params => {
    const {state} = params as {state: LoginState};
    if (state === login) return;
    login = state;
    for (const listener of loginChanged) listener();
  });

  const canLogOut = Boolean(initialized.agentCapabilities?.auth?.logout);
  const canSeeImages = Boolean(
    initialized.agentCapabilities?.promptCapabilities?.image,
  );

  const agent: Agent = {
    info: {
      name: initialized.agentInfo?.name ?? 'unknown',
      version: initialized.agentInfo?.version ?? 'unknown',
    },

    newSession: options => openSession({how: 'new'}, options),
    resumeSession: (id, options) => openSession({how: 'resume', id}, options),

    async options(cwd) {
      const created = (await peer
        .request('session/new', {
          ...profile.sessionParams({cwd}, 'new'),
          cwd,
          mcpServers: [],
        })
        .catch(loginRefused)) as NewSessionResponse;
      // It was only to ask: an agent that can't close one keeps it unused.
      await peer
        .request('session/close', {sessionId: created.sessionId})
        .catch(() => {});
      const settings = toSettings(created.configOptions ?? []);
      const choicesOf = (category: string) =>
        (settings.find(s => s.category === category)?.choices ?? []).map(c => ({
          id: c.value,
          name: c.name,
        }));
      return {
        modes: modesOf(created),
        models: choicesOf('model'),
        efforts: choicesOf('thought_level'),
      };
    },

    logins,

    async login(methodId) {
      const method = offered.find(m => m.id === methodId);
      if (!method || !logins.some(l => l.id === methodId)) {
        throw new UnknownLoginMethodError(methodId);
      }
      if ('type' in method && method.type === 'terminal') {
        // Its own program, with the method's arguments and environment added.
        const base = profile.command();
        await runLogin({
          ...base,
          args: [...(base.args ?? []), ...(method.args ?? [])],
          env: {...(base.env ?? process.env), ...method.env},
        });
        return;
      }
      await peer.request('authenticate', {methodId});
    },

    async signedIn() {
      if (!saysLogin) return null;
      const known = login !== null;
      const {state} = (await peer.request('auth/status', {})) as {
        state: LoginState;
      };
      login = state;
      // One that said so before answers with what it knew, looks again, and
      // tells when that changed: a login made elsewhere is worth the wait.
      if (known && state === 'unauthenticated') {
        await new Promise<void>(resolve => {
          const done = () => {
            clearTimeout(waited);
            loginChanged.delete(done);
            resolve();
          };
          const waited = setTimeout(done, LOGIN_LOOK_MS);
          loginChanged.add(done);
        });
      }
      return login === 'unknown' ? null : login === 'authenticated';
    },

    canLogOut,
    canSeeImages,

    async logout() {
      if (!canLogOut) throw new AgentLogoutUnsupportedError();
      await peer.request('logout', {});
    },

    onExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },

    async close() {
      // An agent listens for changes to its tools for as long as it runs. Only
      // closing the server surely ends that: a cancelled request can be missed
      // once its memory was cleared, and disposing waits for it.
      await Promise.all(toolServers.map(({server}) => server.close()));
      await Promise.all(
        toolServers.map(({registration}) => registration.dispose()),
      );
      connection.close();
    },
  };
  return {agent, exited};
}

/** What an agent says about its login; `unknown` when it can't tell. */
type LoginState = 'authenticated' | 'unauthenticated' | 'unknown';

/** How long an agent gets to look again whether it is logged in. */
const LOGIN_LOOK_MS = 3000;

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
