import {randomUUID} from 'node:crypto';
import {
  AgentLoginRequiredError,
  type ContextReport,
  type PermissionDecision,
  type PermissionRequest,
  type PromptFile,
  type PromptImage,
  type Session,
  type SessionEvent,
  type StopReason,
  type TextChunk,
} from '@tukod/infra-agent';
import type {
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import type {AgentHost, AgentRun} from './agent-host';
import type {SessionScopes} from './session.service';
import {
  PermissionRequestNotFoundError,
  SessionNotFoundError,
} from './session.errors';
import {withReading} from './tool-reading';

export interface LiveSessionDeps {
  agentHost: AgentHost<LiveSession>;
  sessionScopes: SessionScopes;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  /** Hears each new status, once. */
  onStatus: (status: StatusUpdate) => void;
  /** Told as each turn starts, and waited for; then told how it ended. */
  turnHooks: TurnHooks;
}

/** What set a turn off. */
export interface TurnCause {
  /** The workflow's event that led to it, like `comment_added`, if one did. */
  event: string | null;
  /** It carries the person's own words: a message, a comment or an answer. */
  byPerson: boolean;
}

/** How a turn ended: its stop reason, or why it failed. */
export interface TurnEnd {
  stopReason: StopReason | null;
  failure: TurnFailure | null;
  /** What set it off. */
  cause: TurnCause;
  /** What the agent was sent, to send it again. */
  prompt: SentPrompt;
  /** When it started. */
  startedAt: Date;
}

/** What an agent was sent, without the note that went with it. */
export interface SentPrompt {
  text: string;
  images: PromptImage[];
  /** Files sent with it, if any. */
  files?: PromptFile[];
  /** Where it came from, if the person didn't write it. */
  source?: PromptSource;
  /** What set it off, if that was given. */
  cause?: TurnCause;
}

/** Which of a session's turns to stop. */
export interface StopOnly {
  /** The one running now. */
  running: boolean;
  /** Those queued after it, by what set them off. */
  queued: (cause: TurnCause) => boolean;
}

/** What runs around each turn. */
export interface TurnHooks {
  /** Before the prompt goes to the agent; the turn waits for it. */
  before(sessionId: string, workItemId: string | null): Promise<void>;
  /** Once the turn is over, however it ended. */
  after(sessionId: string, workItemId: string | null, end: TurnEnd): void;
}

/**
 * What a session is doing: nothing, a turn, or a turn that waits for a person
 * to answer a permission question.
 */
export type SessionStatus = 'idle' | 'working' | 'waiting';

export interface StatusUpdate {
  status: SessionStatus;
  /** Prompts waiting for the turn in progress to end, in order. */
  queued: QueuedPrompt[];
}

/** A prompt waiting for the turn in progress to end. */
export interface QueuedPrompt {
  /** The sender's own id for it, or one it was given. */
  id: string;
  text: string;
  /** Pictures sent with it. */
  images: PromptImage[];
  /** Files sent with it, if any. */
  files?: PromptFile[];
  /** The answers it tells, if that is what it is. */
  answers?: SentAnswer[];
  /** When it was sent. */
  at: Date;
  /** It waits for more than the turn: what `waits` said it does. */
  held?: true;
}

/** What a watcher hears, in the order it happened. */
export type SessionUpdate =
  /** An event saved to the session's log. */
  | {type: 'event'; event: SessionEventRecord}
  /**
   * A piece of a message or thought as it streams in. It isn't saved: the log
   * gets the whole message or thought as an event once it ends. A `message`,
   * `thought`, `stop` or `failed` event ends the text streamed so far.
   */
  | {type: 'text'; chunk: TextChunk}
  | ({type: 'status'} & StatusUpdate);

/** Where a prompt comes from when the person didn't write it: a workflow. */
export interface PromptSource {
  /** The workflow's node that sent it. */
  nodeId?: string;
  /** Who it shows as from, like "Workflow". */
  from: string;
}

/** An answer to one of the agent's questions, as a prompt tells it. */
export interface SentAnswer {
  taskId: string;
  /** The question's number, like 2 for Q2. */
  number: number;
  question: string;
  /** In words. `null` for one skipped for now. */
  answer: string | null;
  /** The answer it was told before, when this one changes it. */
  was?: string;
}

export interface SendOptions {
  /**
   * When the agent is on a turn: `queue` waits for it to end, and `interrupt`
   * stops it and goes next. Defaults to `queue`.
   */
  whenBusy?: 'queue' | 'interrupt';
  /**
   * Where the prompt comes from, when the person didn't write it. The log
   * keeps it with the prompt; the agent isn't told.
   */
  source?: PromptSource;
  /**
   * Where the person is in the app as they send it, like "TUK-3's board".
   * The agent is told before the text, unless the last prompt that said
   * where they were said the same.
   */
  view?: string;
  /**
   * The work item that is on as the turn starts. Everything the turn logs is
   * tagged with it, until `workOn` says another.
   */
  workItemId?: string | null;
  /**
   * What set it off, kept in the log with the prompt. Left out, the person
   * did, or the workflow when it has a `source`.
   */
  cause?: TurnCause;
  /**
   * Told after the text, and only true now, like what changed since last
   * time: sent again, it would be out of date. One given as a function is
   * worked out as the turn starts.
   */
  note?: string | (() => Promise<string | undefined>);
  /**
   * The answers the text tells the agent, when that is what it is. The queue
   * and the log keep them, to show as the person's own.
   */
  answers?: SentAnswer[];
  /** Pictures sent with the text, like a pasted screenshot. */
  images?: PromptImage[];
  /** Files sent with the text, which the agent is told where to find. */
  files?: PromptFile[];
  /**
   * The sender's own id for it, which the queue and then the log keep, so
   * the sender knows it again in either.
   */
  id?: string;
  /**
   * Whether it still has to wait once the turn it was queued behind is over,
   * like for what the agent asked in that turn. Asked when its turn comes,
   * with when it was sent, and again at each `checkHeld`; what is sent
   * meanwhile goes before it. Never asked for one that goes at once.
   */
  waits?: (sentAt: Date) => Promise<boolean>;
}

/** Why a turn failed: what a `failed` event in the log says. */
export interface TurnFailure {
  reason: 'login_required' | 'agent_exited' | 'error';
  message: string;
}

export type Watcher = (update: SessionUpdate) => void;

/** Events after which no streamed text is in progress. */
const DRAFT_ENDS = new Set(['message', 'thought', 'stop', 'failed']);

/** What waits its turn: a prompt, or a read of the context window. */
type Queued =
  | {
      kind: 'prompt';
      id: string;
      /** The id is the sender's own, so the log keeps it. */
      logId: boolean;
      at: Date;
      text: string;
      images: PromptImage[];
      files: PromptFile[];
      view: string | undefined;
      source: PromptSource | undefined;
      workItemId: string | null;
      cause: TurnCause;
      logCause: boolean;
      note: SendOptions['note'];
      answers: SentAnswer[] | undefined;
      /** Whether it still has to wait. Left out once nothing can hold it. */
      waits?: SendOptions['waits'];
      /** The check it was last found to wait at. */
      heldAt?: number;
      resolve: (stopReason: StopReason) => void;
      reject: (error: unknown) => void;
    }
  | {
      kind: 'context';
      resolve: (usage: ContextReport | null) => void;
      reject: (error: unknown) => void;
    };

/**
 * One session while the app runs: its conversation with the agent, its turns
 * one at a time, what is queued, the questions waiting for a person, and who
 * is watching. Nothing here is saved; the log is. A session whose options
 * have no `canUseTool` asks the person.
 */
export class LiveSession {
  private readonly agentHost: AgentHost<LiveSession>;
  private readonly sessionScopes: SessionScopes;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionEventRepository: SessionEventRepository;
  private readonly onStatus: (status: StatusUpdate) => void;
  private readonly turnHooks: TurnHooks;
  /** The work item that is on in the turn running now. */
  private turnItem: string | null = null;
  /** What set off the turn running now. */
  private turnCause: TurnCause | null = null;
  /** The running turn's cause was given, so the log keeps it. */
  private logCause = false;
  /** What the running turn's prompt was told after its text. */
  private turnNote: string | undefined;
  /** The answers the running turn's prompt tells, when that is what it is. */
  private turnAnswers: SentAnswer[] | undefined;
  /** The running turn's prompt's id, when its sender gave one. */
  private turnPromptId: string | undefined;

  /** Its conversation with the agent, and the program run it is in. */
  private conversation: {session: Session; run: AgentRun} | null = null;
  /** Why the last call on the agent's side failed, as the log has it. */
  private lastFailure: TurnFailure | null = null;
  /** The running turn's prompt has reached the agent, so it can be stopped. */
  private prompted = false;
  /** A stop came before the prompt reached the agent: it stops once it has. */
  private stopWanted = false;
  private turnRunning = false;
  /** A read of the context window runs: the agent isn't working for the person. */
  private readingContext = false;
  private closing = false;
  private readonly queue: Queued[] = [];
  /** Counts the times what is held was to be looked at again. */
  private checks = 0;
  /** Permission questions waiting for a person, by tool call. */
  private readonly asks = new Map<
    string,
    (decision: PermissionDecision) => void
  >();
  private readonly watchers = new Set<Watcher>();
  /** The coding agent its events come from, once a watcher or a turn needs it. */
  private agent = '';
  /** Who is waiting for the turn running now to end. */
  private readonly turnEnds: Array<() => void> = [];
  /** The message or thought streaming in now, as far as watchers have heard. */
  private draft: TextChunk | null = null;
  /**
   * What the last prompt that said where the person was told the agent.
   * `null` if none did, and `undefined` until the log is read.
   */
  private lastContext: string | null | undefined;
  /** The status watchers heard last. */
  private heard: StatusUpdate = {status: 'idle', queued: []};
  /** Where the prompt of the turn running now comes from, if not the person. */
  private turnSource: PromptSource | undefined;
  /**
   * Everything watchers hear goes through here, one after another: saved
   * events, live text and status, in the order they happened.
   */
  private order: Promise<unknown> = Promise.resolve();

  constructor(
    readonly sessionId: string,
    {
      agentHost,
      sessionScopes,
      sessionRepository,
      sessionEventRepository,
      onStatus,
      turnHooks,
    }: LiveSessionDeps,
  ) {
    this.agentHost = agentHost;
    this.sessionScopes = sessionScopes;
    this.sessionRepository = sessionRepository;
    this.sessionEventRepository = sessionEventRepository;
    this.onStatus = onStatus;
    this.turnHooks = turnHooks;
  }

  /** The work item that is on in the turn running now, if any. */
  get currentItem(): string | null {
    return this.turnRunning ? this.turnItem : null;
  }

  /** From now on, what the running turn logs is about this work item, or none. */
  workOn(workItemId: string | null): void {
    if (this.turnRunning) this.turnItem = workItemId;
  }

  /** What set off the turn running now. `null` when none is. */
  get currentCause(): TurnCause | null {
    return this.turnRunning ? this.turnCause : null;
  }

  /** What set off the turn running now and those queued after it, in order. */
  get causes(): TurnCause[] {
    const running = this.currentCause;
    return [
      ...(running === null ? [] : [running]),
      ...this.queue.flatMap(item =>
        item.kind === 'prompt' ? [item.cause] : [],
      ),
    ];
  }

  get status(): StatusUpdate {
    const status =
      this.asks.size > 0
        ? 'waiting'
        : this.turnRunning && !this.readingContext
          ? 'working'
          : 'idle';
    return {
      status,
      queued: this.queue.flatMap(item =>
        item.kind === 'prompt'
          ? [
              {
                id: item.id,
                text: item.text,
                images: item.images,
                ...(item.files.length > 0 && {files: item.files}),
                ...(item.answers !== undefined && {answers: item.answers}),
                at: item.at,
                ...(item.heldAt !== undefined && {held: true as const}),
              },
            ]
          : [],
      ),
    };
  }

  /**
   * Gives the agent a prompt, and resolves when its turn ends. The first
   * time, it starts the agent, or resumes the conversation it had before. A
   * prompt dropped by a stop resolves `cancelled`.
   */
  send(
    text: string,
    {
      whenBusy = 'queue',
      view,
      source,
      workItemId = null,
      cause,
      note,
      answers,
      images = [],
      files = [],
      id,
      waits,
    }: SendOptions = {},
  ): Promise<StopReason> {
    // It joins the queue at once, so prompts and stops keep the order they
    // were called in.
    let item!: Queued;
    const done = new Promise<StopReason>((resolve, reject) => {
      item = {
        kind: 'prompt',
        id: id ?? randomUUID(),
        logId: id !== undefined,
        at: new Date(),
        text,
        images,
        files,
        view,
        source,
        workItemId,
        cause: cause ?? {event: null, byPerson: source === undefined},
        logCause: cause !== undefined,
        note,
        answers,
        // One that goes at once answers to what is there now.
        ...(waits !== undefined &&
          whenBusy === 'queue' &&
          this.turnRunning && {waits}),
        resolve,
        reject,
      };
    });
    if (whenBusy === 'interrupt' && this.turnRunning) {
      this.queue.unshift(item);
      this.stopTurn().catch((error: unknown) => {
        const at = this.queue.indexOf(item);
        if (at === -1) return;
        this.queue.splice(at, 1);
        item.reject(error);
      });
    } else {
      this.queue.push(item);
    }
    void this.drain();
    return done;
  }

  /**
   * Reads what fills the session's context window, once the turn running
   * now and the prompts before it are done. It doesn't show the session as
   * working, isn't among what is queued, and only a `context` event is
   * logged. `null` from an agent that can't say.
   */
  readContext(): Promise<ContextReport | null> {
    const done = new Promise<ContextReport | null>((resolve, reject) => {
      this.queue.push({kind: 'context', resolve, reject});
    });
    void this.drain();
    return done;
  }

  /** Stops the agent's turn, and drops the prompts queued after it, or `only` some. */
  async stop(only?: StopOnly): Promise<void> {
    this.dropQueued(only?.queued);
    if (only?.running ?? true) await this.stopTurn();
    this.publishStatus();
  }

  /**
   * Stops the agent's turn, and gives it the queued prompt with this id next;
   * the others stay queued. It waits for nothing else anymore. One already
   * sent is left alone.
   */
  async sendQueuedNow(id: string): Promise<void> {
    const item = this.takeQueued(id);
    if (!item) return;
    delete item.waits;
    delete item.heldAt;
    this.queue.unshift(item);
    this.publishStatus();
    if (this.turnRunning) await this.stopTurn();
    else void this.drain();
  }

  /** Looks again at whether each prompt that is held still has to wait. */
  checkHeld(): void {
    this.checks++;
    void this.drain();
  }

  /** Drops the queued prompt with this id: it ends `cancelled`. One already sent is left alone. */
  removeQueued(id: string): void {
    this.takeQueued(id)?.resolve('cancelled');
    this.publishStatus();
  }

  /** Answers the permission question the turn is waiting on. */
  answerPermission(toolCallId: string, decision: PermissionDecision): void {
    const answer = this.asks.get(toolCallId);
    if (!answer) throw new PermissionRequestNotFoundError(toolCallId);
    this.asks.delete(toolCallId);
    answer(decision);
    this.publishStatus();
  }

  /**
   * Calls `watcher` with the status, then the saved events after `afterSeq`,
   * then the text streaming in so far, and then everything new as it
   * happens. Nothing is missed or heard twice.
   */
  watch(watcher: Watcher, afterSeq = 0): () => void {
    let watching = true;
    this.inOrder(async () => {
      if (!watching) return;
      const session = await this.sessionRepository.getSession(this.sessionId);
      this.agent = session?.agent ?? '';
      const missed = await this.sessionEventRepository.listEventsBySession(
        this.sessionId,
        afterSeq,
      );
      watcher({type: 'status', ...this.heard});
      for (const event of missed) {
        watcher({type: 'event', event: withReading(event, this.agent)});
      }
      if (this.draft) watcher({type: 'text', chunk: this.draft});
      this.watchers.add(watcher);
    });
    return () => {
      watching = false;
      this.watchers.delete(watcher);
    };
  }

  /**
   * Saves an event of tukod's own to the log, like a work item moving, in
   * order with the agent's. Watchers hear it like any other.
   */
  log(
    type: string,
    data: unknown,
    workItemId?: string | null,
  ): Promise<SessionEventRecord> {
    return this.save({type, at: new Date(), data}, workItemId);
  }

  /**
   * Resolves once the turn running now has ended, however it ended, and all
   * it logged is saved, so the session can go.
   */
  async afterTurn(): Promise<void> {
    if (this.turnRunning) {
      await new Promise<void>(resolve => this.turnEnds.push(resolve));
    }
    await this.order;
  }

  /**
   * Gives a conversation already going the mode, model and effort its
   * session is set to now, as far as its agent offers them. A conversation
   * not started yet gets them when it starts.
   */
  async applySettings(): Promise<void> {
    const conversation = this.conversation;
    if (!conversation || conversation.run.hasExited) return;
    const {mode, model, effort} = await this.sessionScopes.sessionOptions(
      await this.record(),
    );
    const {session} = conversation;
    for (const [category, value] of [
      ['model', model],
      ['thought_level', effort],
    ] as const) {
      if (value === undefined) continue;
      const setting = session.settings.find(s => s.category === category);
      if (
        setting &&
        setting.value !== value &&
        setting.choices.some(c => c.value === value)
      ) {
        await session.set(setting.id, value);
      }
    }
    if (mode !== undefined) await session.setMode(mode).catch(() => {});
  }

  /**
   * Lets its conversation go with the agent, which ends what it runs for it.
   * Its turn should have ended first.
   */
  async endConversation(): Promise<void> {
    const conversation = this.conversation;
    this.conversation = null;
    if (conversation && !conversation.run.hasExited) {
      await conversation.session.close();
    }
  }

  /** The app is closing: queued prompts resolve `cancelled`, and no failure is logged. */
  close(): void {
    this.closing = true;
    this.conversation = null;
    this.dropAsks();
    this.dropQueued();
  }

  /**
   * What was waiting won't run: a prompt ends cancelled, a read with nothing.
   * With `which`, only the prompts set off by what it says.
   */
  private dropQueued(which?: (cause: TurnCause) => boolean): void {
    for (const item of this.queue.splice(0)) {
      if (which && !(item.kind === 'prompt' && which(item.cause))) {
        this.queue.push(item);
      } else if (item.kind === 'prompt') item.resolve('cancelled');
      else item.resolve(null);
    }
  }

  /** Takes the prompt with this id out of the queue, if it still waits there. */
  private takeQueued(id: string): Extract<Queued, {kind: 'prompt'}> | null {
    const at = this.queue.findIndex(
      item => item.kind === 'prompt' && item.id === id,
    );
    const [item] = at === -1 ? [] : this.queue.splice(at, 1);
    return item?.kind === 'prompt' ? item : null;
  }

  /** The first in the queue that isn't held since the last check. */
  private nextUp(): Queued | undefined {
    return this.queue.find(
      item => item.kind !== 'prompt' || item.heldAt !== this.checks,
    );
  }

  /** Runs the queued prompts one turn at a time. */
  private async drain(): Promise<void> {
    if (this.turnRunning) {
      this.publishStatus();
      return;
    }
    this.turnRunning = true;
    for (let next = this.nextUp(); next; next = this.nextUp()) {
      if (next.kind === 'prompt' && next.waits) {
        const {checks} = this;
        const asked = next.waits;
        const waits = await asked(next.at).catch(() => false);
        // Dropped, or to be sent now, while it was asked.
        if (!this.queue.includes(next)) continue;
        if (waits && next.waits === asked) {
          next.heldAt = checks;
          continue;
        }
      }
      this.queue.splice(this.queue.indexOf(next), 1);
      this.prompted = false;
      this.stopWanted = false;
      this.readingContext = next.kind === 'context';
      this.turnCause = next.kind === 'prompt' ? next.cause : null;
      this.turnItem = null;
      this.publishStatus();
      try {
        if (next.kind === 'prompt') {
          const {workItemId: item, cause} = next;
          const startedAt = new Date();
          this.turnItem = item;
          this.logCause = next.logCause;
          const note =
            typeof next.note === 'function' ? await next.note() : next.note;
          this.turnNote = note;
          this.turnAnswers = next.answers;
          this.turnPromptId = next.logId ? next.id : undefined;
          const prompt: SentPrompt = {
            text: next.text,
            images: next.images,
            ...(next.files.length > 0 && {files: next.files}),
            ...(next.source !== undefined && {source: next.source}),
            ...(next.logCause && {cause}),
          };
          await this.turnHooks.before(this.sessionId, item).catch(() => {});
          this.lastFailure = null;
          try {
            const stopReason = await this.runTurn(
              note === undefined ? next.text : `${next.text}\n\n${note}`,
              {images: next.images, files: next.files},
              next.view,
              next.source,
            );
            this.turnHooks.after(this.sessionId, this.turnItem, {
              stopReason,
              failure: null,
              cause,
              prompt,
              startedAt,
            });
            next.resolve(stopReason);
          } catch (error) {
            this.turnHooks.after(this.sessionId, this.turnItem, {
              stopReason: null,
              failure: this.closing
                ? null
                : (this.lastFailure ?? failureOf(error, null)),
              cause,
              prompt,
              startedAt,
            });
            throw error;
          }
        } else {
          next.resolve(await this.inConversation(s => s.readContext()));
        }
      } catch (error) {
        next.reject(error);
      }
      this.readingContext = false;
      for (const end of this.turnEnds.splice(0)) end();
    }
    this.turnRunning = false;
    this.publishStatus();
  }

  private runTurn(
    text: string,
    {images, files}: {images: PromptImage[]; files: PromptFile[]},
    view: string | undefined,
    source: PromptSource | undefined,
  ): Promise<StopReason> {
    return this.inConversation(async session => {
      const context = await this.contextFor(view);
      // The agent logs the prompt as it sends it, which is where it gets
      // its source.
      this.turnSource = source;
      const sending = session.send(text, {
        ...(context !== undefined && {context}),
        ...(images.length > 0 && {images}),
        ...(files.length > 0 && {files}),
      });
      this.prompted = true;
      // Stopped before the agent had the prompt, as while it was starting:
      // it stops now that it has.
      if (this.stopWanted) {
        this.stopWanted = false;
        void session.stop();
      }
      return sending;
    });
  }

  /**
   * Runs `work` on the agent's side of the session, starting the agent or
   * the session first if they aren't running.
   */
  private async inConversation<T>(
    work: (session: Session) => Promise<T>,
  ): Promise<T> {
    const current =
      this.conversation && !this.conversation.run.hasExited
        ? this.conversation
        : null;
    // A session that doesn't exist fails before the agent starts or the log
    // hears of it.
    const record = current ? null : await this.record();
    if (record !== null) this.agent = record.agent;
    const run =
      current?.run ?? this.agentHost.run((record as SessionRecord).agent);
    const turn = (async () => {
      const session =
        current?.session ?? (await this.open(record as SessionRecord, run));
      return work(session);
    })();
    // If the program exits first, the turn is over; whatever it does after
    // that is too late to matter.
    turn.catch(() => {});
    try {
      return await Promise.race([turn, run.exited]);
    } catch (error) {
      // Nobody can answer what the gone program asked.
      if (run.hasExited) this.dropAsks();
      const failure = failureOf(error, run);
      this.lastFailure = failure;
      if (!this.closing) {
        void this.save({type: 'failed', at: new Date(), data: failure});
      }
      throw error;
    } finally {
      await this.order;
    }
  }

  private async stopTurn(): Promise<void> {
    // The agent hears the stop first, so a question it is waiting on is
    // answered as cancelled.
    const early = this.turnRunning && !this.prompted;
    if (early) this.stopWanted = true;
    const stopping = early ? undefined : this.conversation?.session.stop();
    this.dropAsks();
    await stopping;
  }

  private async open(record: SessionRecord, run: AgentRun): Promise<Session> {
    const agent = await run.agent;
    const options = await this.sessionScopes.sessionOptions(record);
    const scoped = {
      ...options,
      canUseTool:
        options.canUseTool ??
        ((request: PermissionRequest) => this.ask(request)),
    };

    let session: Session | null = null;
    if (session === null && record.agentSessionId !== null) {
      try {
        session = await agent.resumeSession(record.agentSessionId, scoped);
      } catch (error) {
        // The agent no longer has it, so it starts over. The log says so.
        void this.save({
          type: 'resume_failed',
          at: new Date(),
          data: {
            message: error instanceof Error ? error.message : String(error),
          },
        });
      }
    }
    if (session === null) {
      session = await agent.newSession(scoped);
      await this.sessionRepository.updateSession(this.sessionId, {
        agentSessionId: session.id,
      });
    }

    session.onEvent(event => void this.save(this.sourced(event)));
    session.onChunk(chunk => this.publishText(chunk));
    if (!run.hasExited && !this.closing) this.conversation = {session, run};
    return session;
  }

  /**
   * What the agent is told before a prompt sent from `view`: where the
   * person is, unless the last prompt that said so said the same.
   */
  private async contextFor(
    view: string | undefined,
  ): Promise<string | undefined> {
    if (view === undefined) return undefined;
    this.lastContext ??= contextIn(
      await this.sessionEventRepository.listEventsBySession(this.sessionId),
    );
    const context = `The person is looking at ${view}.`;
    return context === this.lastContext ? undefined : context;
  }

  /**
   * The event as the log keeps it: a prompt the person didn't write says
   * where it comes from, what set it off if that was given, and what of it
   * is a note. Any keeps the id its sender gave it. A turn has one prompt, its own.
   */
  private sourced(
    event: SessionEvent,
  ): SessionEvent | {type: string; at: Date; data: unknown} {
    if (event.type !== 'prompt') return event;
    if (
      this.turnSource === undefined &&
      !this.logCause &&
      this.turnNote === undefined &&
      this.turnAnswers === undefined &&
      this.turnPromptId === undefined
    ) {
      return event;
    }
    return {
      ...event,
      data: {
        ...event.data,
        ...(this.turnSource !== undefined && {source: this.turnSource}),
        ...(this.logCause && {cause: this.turnCause}),
        ...(this.turnNote !== undefined && {note: this.turnNote}),
        ...(this.turnAnswers !== undefined && {answers: this.turnAnswers}),
        ...(this.turnPromptId !== undefined && {id: this.turnPromptId}),
      },
    };
  }

  /** Puts the agent's question to the person, and waits for their answer. */
  private ask({toolCall}: PermissionRequest): Promise<PermissionDecision> {
    return new Promise(answer => {
      this.asks.set(toolCall.id, answer);
      void this.save({
        type: 'permission_asked',
        at: new Date(),
        data: {toolCallId: toolCall.id, toolCall},
      });
      this.publishStatus();
    });
  }

  /** Questions nobody can answer anymore are answered as rejected. */
  private dropAsks(): void {
    if (this.asks.size === 0) return;
    const answers = [...this.asks.values()];
    this.asks.clear();
    for (const answer of answers) answer('reject');
    this.publishStatus();
  }

  private async record(): Promise<SessionRecord> {
    const session = await this.sessionRepository.getSession(this.sessionId);
    if (session === null) throw new SessionNotFoundError(this.sessionId);
    return session;
  }

  private publishStatus(): void {
    const now = this.status;
    this.inOrder(() => {
      if (
        this.heard.status === now.status &&
        idsOf(this.heard) === idsOf(now)
      ) {
        return;
      }
      this.heard = now;
      this.tell({type: 'status', ...now});
      this.onStatus(now);
    });
  }

  private publishText(chunk: TextChunk): void {
    this.inOrder(() => {
      const draft = this.draft;
      this.draft =
        draft?.kind === chunk.kind
          ? {
              kind: chunk.kind,
              text: draft.text + chunk.text,
              messageId: chunk.messageId ?? draft.messageId,
            }
          : chunk;
      this.tell({type: 'text', chunk});
    });
  }

  /**
   * Resolves with the event once it is saved and watchers have heard it.
   * It's tagged with the work item given, or else the one its turn does.
   */
  private save(
    event: SessionEvent | {type: string; at: Date; data: unknown},
    workItemId?: string | null,
  ): Promise<SessionEventRecord> {
    const during = this.currentItem;
    return new Promise((resolve, reject) => {
      this.inOrder(async () => {
        try {
          const record = await this.sessionEventRepository.createEvent({
            sessionId: this.sessionId,
            createdAt: event.at,
            type: event.type,
            data: event.data,
            workItemId: workItemId ?? during,
          });
          // The streamed text is done once it is saved whole, or its turn
          // is over.
          if (DRAFT_ENDS.has(record.type)) this.draft = null;
          // The agent has been told it, now that it is saved as sent.
          this.lastContext = contextIn([record]) ?? this.lastContext;
          this.tell({type: 'event', event: withReading(record, this.agent)});
          resolve(record);
        } catch (error) {
          // What comes after it still runs.
          reject(error);
        }
      });
    });
  }

  private inOrder(work: () => unknown): void {
    this.order = this.order.then(work);
  }

  private tell(update: SessionUpdate): void {
    for (const watcher of this.watchers) watcher(update);
  }
}

/** What an agent was sent, from the prompt its log keeps. */
export function sentPrompt(data: unknown): SentPrompt {
  const {text, note, images, files, source, cause} = (data ?? {}) as {
    text?: unknown;
    note?: unknown;
    images?: PromptImage[];
    files?: PromptFile[];
    source?: PromptSource;
    cause?: TurnCause;
  };
  const whole = typeof text === 'string' ? text : '';
  const end = typeof note === 'string' ? `\n\n${note}` : '';
  return {
    text: whole.endsWith(end)
      ? whole.slice(0, whole.length - end.length)
      : whole,
    images: images ?? [],
    ...(files !== undefined && {files}),
    ...(source !== undefined && {source}),
    ...(cause !== undefined && {cause}),
  };
}

/** What is queued, as its ids in order and which are held, to tell whether it changed. */
function idsOf({queued}: StatusUpdate): string {
  return queued.map(({id, held}) => (held ? `${id}\0held` : id)).join('\0');
}

/** The context the latest prompt among `events` carried. `null` if none did. */
function contextIn(events: SessionEventRecord[]): string | null {
  for (const event of events.toReversed()) {
    if (event.type !== 'prompt') continue;
    const {context} = (event.data ?? {}) as {context?: unknown};
    if (typeof context === 'string') return context;
  }
  return null;
}

function failureOf(error: unknown, run: AgentRun | null): TurnFailure {
  const message = error instanceof Error ? error.message : String(error);
  if (error instanceof AgentLoginRequiredError) {
    return {reason: 'login_required', message};
  }
  if (run?.hasExited) return {reason: 'agent_exited', message};
  return {reason: 'error', message};
}
