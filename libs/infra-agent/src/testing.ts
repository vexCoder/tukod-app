// Test helpers: a fake agent with saved answers, for other packages' tests.
import {
  AgentLoginRequiredError,
  type Agent,
  type PermissionDecision,
  type PermissionRequest,
  type PromptOptions,
  type Session,
  type SessionEvent,
  type SessionOptions,
  type StopReason,
  type TextChunk,
  type ToolCall,
  type ToolKind,
} from './types';
import type {ContextReport} from './context-report';

type Decide = (
  request: PermissionRequest,
) => PermissionDecision | Promise<PermissionDecision>;

/** What a fake session's context holds, as Claude Code's `/context` reports it. */
export const SAMPLE_CONTEXT: ContextReport = {
  model: 'claude-opus-5-5',
  used: 538_400,
  size: 1_000_000,
  rows: [
    {name: 'System prompt', tokens: 4_100, kind: 'used'},
    {name: 'System tools', tokens: 18_700, kind: 'used'},
    {name: 'MCP tools', tokens: 9_200, kind: 'used'},
    {name: 'Memory files', tokens: 1_900, kind: 'used'},
    {name: 'Messages', tokens: 504_500, kind: 'used'},
    {name: 'Free space', tokens: 428_600, kind: 'free'},
    {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
    {name: 'MCP tools (deferred)', tokens: 12_000, kind: 'deferred'},
  ],
  details: [
    {
      name: 'MCP tools',
      items: [
        {name: 'mcp__tukod__finish_work_item', tokens: 900, from: 'tukod'},
      ],
    },
    {
      name: 'Memory files',
      items: [
        {name: 'W:/work/linkhq/CLAUDE.md', tokens: 1_900, from: 'Project'},
      ],
    },
  ],
};

/**
 * Saved answers in place of a real agent, behaving the way infra-agent's
 * sessions do: each message logs `prompt`, streams the reply word by word,
 * logs it whole as `message`, then logs `stop`.
 *
 * - `ask <kind>` first asks permission for a tool of that kind, and the reply
 *   says what was decided.
 * - `wait` streams its reply, then keeps the turn open until `finish()` or
 *   `stop()`. A stopped turn still logs what it streamed, as the real ones do.
 * - `fail` fails the turn, and `login` fails it because the agent needs a login.
 *
 * `readContext()` answers with `context`, and logs it as a `context` event.
 */
export class FakeAgent implements Agent {
  /** What every session's `readContext()` answers; `null` as an agent that can't say. */
  context: ContextReport | null = SAMPLE_CONTEXT;
  readonly info = {name: 'fake-agent', version: '1.0.0'};
  readonly started: Array<{
    how: 'new' | 'resume' | 'fork';
    id: string;
    options: SessionOptions;
    /** The session a fork started from. */
    forkedFrom?: string;
  }> = [];
  /** The ids `resumeSession` still knows. */
  readonly known = new Set<string>();
  /** Every session it opened, in order. */
  readonly sessions: FakeSession[] = [];
  closed = false;
  private count = 0;
  private readonly exitListeners = new Set<(code: number | null) => void>();

  newSession(options: SessionOptions): Promise<Session> {
    this.count += 1;
    const id = `acp-${this.count}`;
    this.known.add(id);
    this.started.push({how: 'new', id, options});
    return Promise.resolve(this.open(id, options));
  }

  resumeSession(id: string, options: SessionOptions): Promise<Session> {
    if (!this.known.has(id)) {
      return Promise.reject(
        new Error(`No conversation found with session ID: ${id}`),
      );
    }
    this.started.push({how: 'resume', id, options});
    return Promise.resolve(this.open(id, options));
  }

  /** Forks a session it knows; `started` says where the fork came from. */
  forkSession(fromId: string, options: SessionOptions): Promise<Session> {
    if (!this.known.has(fromId)) {
      return Promise.reject(
        new Error(`No conversation found with session ID: ${fromId}`),
      );
    }
    this.count += 1;
    const id = `acp-${this.count}`;
    this.known.add(id);
    this.started.push({how: 'fork', id, options, forkedFrom: fromId});
    return Promise.resolve(this.open(id, options));
  }

  onExit(listener: (code: number | null) => void): () => void {
    this.exitListeners.add(listener);
    return () => this.exitListeners.delete(listener);
  }

  /** As if the agent program died: its exit listeners hear it, and running turns fail. */
  exit(code: number | null = 1): void {
    for (const listener of this.exitListeners) listener(code);
    for (const session of this.sessions) session.crash();
  }

  close(): Promise<void> {
    this.closed = true;
    for (const listener of this.exitListeners) listener(null);
    return Promise.resolve();
  }

  private open(id: string, options: SessionOptions): FakeSession {
    const session = FakeSession.with(id, options, () => this.context);
    this.sessions.push(session);
    return session;
  }
}

/** How the turn in progress can end early. */
interface Turn {
  finish: () => void;
  cancel: () => void;
  abort: (error: Error) => void;
}

export class FakeSession implements Session {
  readonly settings = [];
  private decide: Decide | null = null;
  private readonly listeners = new Set<(event: SessionEvent) => void>();
  private readonly chunkListeners = new Set<(chunk: TextChunk) => void>();
  private turn: Turn | null = null;

  /** How many times its context was read. */
  contextReads = 0;

  constructor(
    readonly id: string,
    private readonly context: () => ContextReport | null = () => SAMPLE_CONTEXT,
  ) {}

  /** A session that asks `canUseTool` from its options, as infra-agent's do. */
  static with(
    id: string,
    options: SessionOptions,
    context?: () => ContextReport | null,
  ): FakeSession {
    const session = new FakeSession(id, context);
    if (options.canUseTool) session.onPermission(options.canUseTool);
    return session;
  }

  readContext(): Promise<ContextReport | null> {
    // As infra-agent's would, it would mix with the turn's own text.
    if (this.turn) {
      return Promise.reject(new Error('The context was read during a turn.'));
    }
    this.contextReads += 1;
    const usage = this.context();
    if (usage) this.emit({type: 'context', at: new Date(), data: usage});
    return Promise.resolve(usage);
  }

  async send(text: string, {context}: PromptOptions = {}): Promise<StopReason> {
    this.emit({
      type: 'prompt',
      at: new Date(),
      data: context === undefined ? {text} : {text, context},
    });
    if (text === 'fail') throw new Error('The agent hit an error.');
    if (text === 'login') {
      throw new AgentLoginRequiredError('Log in to the agent first.');
    }

    const turn = {} as Turn;
    const finished = new Promise<'finished'>(resolve => {
      turn.finish = () => resolve('finished');
    });
    // Like infra-agent's, a stop answers a waiting permission request as
    // cancelled at once, before anything else can answer it.
    const cancelled = new Promise<'cancelled'>(resolve => {
      turn.cancel = () => resolve('cancelled');
    });
    const aborted = new Promise<never>((_, reject) => {
      turn.abort = reject;
    });
    // A crash may come while nothing is waiting on the turn yet.
    aborted.catch(() => {});
    this.turn = turn;
    try {
      let reply = `You said: ${text}`;
      const asked = /^ask (\S+)$/.exec(text);
      if (asked) {
        const toolCall = {
          id: 'call-1',
          name: null,
          kind: asked[1] as ToolKind,
          title: `A ${asked[1]} tool`,
        } as unknown as ToolCall;
        const decision = await Promise.race([
          Promise.resolve(this.decide ? this.decide({toolCall}) : 'reject'),
          cancelled,
          aborted,
        ]);
        this.emit({
          type: 'permission',
          at: new Date(),
          data: {toolCallId: 'call-1', decision, request: {toolCall}},
        });
        if (decision === 'cancelled') return this.stopped('cancelled');
        reply = `It was ${decision === 'allow' ? 'allowed' : 'rejected'}.`;
      }
      for (const piece of reply.split(/(?<= )/)) {
        for (const listener of this.chunkListeners) {
          listener({kind: 'message', text: piece, messageId: null});
        }
      }
      const how =
        text === 'wait'
          ? await Promise.race([finished, cancelled, aborted])
          : 'finished';
      this.emit({
        type: 'message',
        at: new Date(),
        data: {text: reply, messageId: null},
      });
      return this.stopped(how === 'cancelled' ? 'cancelled' : 'end_turn');
    } finally {
      this.turn = null;
    }
  }

  /** Ends a `wait` turn. */
  finish(): void {
    this.turn?.finish();
  }

  stop(): Promise<void> {
    this.emit({type: 'cancel', at: new Date(), data: {}});
    this.turn?.cancel();
    return Promise.resolve();
  }

  /** The agent program is gone: the running turn fails. */
  crash(): void {
    this.turn?.abort(new Error('The agent exited.'));
  }

  set(): Promise<void> {
    return Promise.resolve();
  }

  onPermission(decide: Decide): void {
    this.decide = decide;
  }

  onEvent(listener: (event: SessionEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  onChunk(listener: (chunk: TextChunk) => void): () => void {
    this.chunkListeners.add(listener);
    return () => this.chunkListeners.delete(listener);
  }

  onMessage(): () => void {
    return () => {};
  }

  onToolCall(): () => void {
    return () => {};
  }

  onUsage(): () => void {
    return () => {};
  }

  onPlan(): () => void {
    return () => {};
  }

  onSettings(): () => void {
    return () => {};
  }

  private stopped(stopReason: StopReason): StopReason {
    this.emit({type: 'stop', at: new Date(), data: {stopReason}});
    return stopReason;
  }

  private emit(event: SessionEvent): void {
    for (const listener of this.listeners) listener(event);
  }
}
