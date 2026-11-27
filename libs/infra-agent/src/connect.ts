import {spawn} from 'node:child_process';
import {Readable, Writable} from 'node:stream';
import {
  client,
  ndJsonStream,
  PROTOCOL_VERSION,
  type Stream,
} from '@agentclientprotocol/sdk';
import type {AgentProfile} from './profile';
import {createSession, type SessionController} from './session';
import type {Agent, AgentCommand} from './types';

interface Opened {
  agent: Agent;
  /** Tells the agent's exit listeners that it is gone. */
  exited: (code: number | null) => void;
}

async function open(stream: Stream, profile: AgentProfile): Promise<Opened> {
  const sessions = new Map<string, SessionController>();
  const app = client({name: 'tukod'})
    .onRequest('session/request_permission', ({params}) => {
      const session = sessions.get(params.sessionId);
      return session
        ? session.handlePermission(params)
        : {outcome: {outcome: 'cancelled' as const}};
    })
    .onNotification('session/update', ({params}) => {
      sessions.get(params.sessionId)?.handleUpdate(params.update);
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

  const agent: Agent = {
    info: {
      name: initialized.agentInfo?.name ?? 'unknown',
      version: initialized.agentInfo?.version ?? 'unknown',
    },

    async newSession({cwd, settings = {}, systemPrompt, mcpServers = []}) {
      const response = await peer.request('session/new', {
        cwd,
        mcpServers,
        ...(systemPrompt && {
          systemPrompt: {
            mode: systemPrompt.mode,
            content: [{type: 'text' as const, text: systemPrompt.text}],
          },
        }),
      });
      const controller = createSession(
        peer,
        response.sessionId,
        response.configOptions ?? [],
        call => profile.commandOf(call),
      );
      sessions.set(response.sessionId, controller);

      if (profile.askFirstMode) await controller.setMode(profile.askFirstMode);
      for (const [id, value] of Object.entries(settings))
        await controller.session.set(id, value);
      return controller.session;
    },

    onExit(listener) {
      exitListeners.add(listener);
      return () => exitListeners.delete(listener);
    },

    async close() {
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
