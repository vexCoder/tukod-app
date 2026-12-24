import type {
  ContextReport,
  PermissionDecision,
  SessionOptions,
  StopReason,
} from '@tukod/infra-agent';
import type {
  AutoCompact,
  ProjectRepository,
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {SentFileService} from '../files/sent-file.service';
import type {AgentHost} from './agent-host';
import {
  LiveSession,
  type SendOptions,
  type StatusUpdate,
  type TurnCause,
  type StopOnly,
  type TurnEnd,
  type Watcher,
} from './live-session';
import {
  ChatStartedError,
  NotAChatError,
  PermissionRequestNotFoundError,
  SessionNotFoundError,
} from './session.errors';
import {withReading} from './tool-reading';

/** How each session starts, by what it belongs to: a project, or a task's named agent. */
export interface SessionScopes {
  sessionOptions(session: SessionRecord): Promise<SessionOptions>;
}

/** A session of one of a task's named agents, to make. */
export interface NewTaskSession {
  projectId: string;
  taskId: string;
  /** The named agent. */
  agentId: string;
  /** The coding agent it runs on; the host's own when not given. */
  agent?: string;
}

/** What a chat can change about itself. */
export interface ChatChanges {
  /** Its coding agent: only until its first message. */
  agent?: string;
  mode?: string | null;
  model?: string | null;
  effort?: string | null;
  /** Taken when its conversation starts, not by one already going. */
  autoCompact?: AutoCompact | null;
}

/** Hears a turn start, before the agent does; the turn waits for it. */
export type TurnStartListener = (
  session: SessionRecord,
  workItemId: string | null,
) => Promise<void>;

/** Hears how a turn ended. */
export type TurnEndListener = (
  session: SessionRecord,
  workItemId: string | null,
  end: TurnEnd,
) => void;

export interface SessionServiceDeps {
  projectRepository: ProjectRepository;
  sessionScopes: SessionScopes;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  agentHost: AgentHost<LiveSession>;
  sentFileService: Pick<SentFileService, 'forgetFiles'>;
}

/** A session as it is saved, and what it is doing now. */
export type SessionState = SessionRecord & StatusUpdate;

/**
 * One of the project's chats: a session, named by the first line of its
 * first message; `null` until one is sent.
 */
export type ChatState = SessionState & {title: string | null};

/** The first line of what was sent, with something on it, trimmed. */
function titleOf(prompt: SessionEventRecord | null): string | null {
  const text = (prompt?.data as {text?: unknown} | null)?.text;
  if (typeof text !== 'string') return null;
  return (
    text
      .split('\n')
      .map(line => line.trim())
      .find(line => line !== '') ?? null
  );
}

/** Hears a session's new status: what it is doing now. */
export type StatusListener = (sessionId: string, status: StatusUpdate) => void;

const IDLE: StatusUpdate = {status: 'idle', queued: []};

/** How long an agent gets to stop, and to let a conversation go. */
const END_WAIT_MS = 10_000;

/**
 * Conversations with an agent, kept across restarts. It holds nothing
 * itself: what is saved is in the repositories, and what a session is doing
 * now is its LiveSession, kept by the agent host. A session is a chat, one a
 * task's named agent works in, or a task's story, where what happens to the
 * task is logged. It runs with the options its scope gives it.
 */
export class SessionService {
  private readonly projectRepository: ProjectRepository;
  private readonly sessionScopes: SessionScopes;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionEventRepository: SessionEventRepository;
  private readonly agentHost: AgentHost<LiveSession>;
  private readonly sentFileService: Pick<SentFileService, 'forgetFiles'>;
  private readonly statusListeners = new Set<StatusListener>();
  private readonly turnStartListeners = new Set<TurnStartListener>();
  private readonly turnEndListeners = new Set<TurnEndListener>();
  /** Ended turns whose listeners haven't been told yet. */
  private readonly telling = new Set<Promise<void>>();
  /** Tasks' stories being found or made, so two asks at once make one. */
  private readonly stories = new Map<string, Promise<SessionState>>();

  constructor({
    projectRepository,
    sessionScopes,
    sessionRepository,
    sessionEventRepository,
    agentHost,
    sentFileService,
  }: SessionServiceDeps) {
    this.projectRepository = projectRepository;
    this.sessionScopes = sessionScopes;
    this.sessionRepository = sessionRepository;
    this.sessionEventRepository = sessionEventRepository;
    this.agentHost = agentHost;
    this.sentFileService = sentFileService;
  }

  /**
   * The project's latest chat, made the first time one is asked for; with
   * `null`, the latest chat with no project.
   */
  async getProjectSession(projectId: string | null): Promise<ChatState> {
    const chats = await this.listProjectSessions(projectId);
    return chats.at(-1) ?? this.createProjectSession(projectId);
  }

  /**
   * The project's chats, oldest first, each named by its first message; with
   * `null`, the chats with no project. Its tasks' sessions aren't among them.
   */
  async listProjectSessions(projectId: string | null): Promise<ChatState[]> {
    await this.known(projectId);
    const chats = await this.sessionRepository.listSessionsByProject(projectId);
    return Promise.all(
      chats.map(async session => ({
        ...this.stateOf(session),
        title: titleOf(
          await this.sessionEventRepository.getFirstEvent(session.id, [
            'prompt',
          ]),
        ),
      })),
    );
  }

  /**
   * A new chat in the project, or with `null` in none, on the coding agent
   * given or the host's own, untitled until its first message.
   */
  async createProjectSession(
    projectId: string | null,
    {agent}: {agent?: string} = {},
  ): Promise<ChatState> {
    await this.known(projectId);
    return {
      ...this.stateOf(
        await this.sessionRepository.createSession({
          projectId,
          agent: agent ?? this.agentHost.agentId,
        }),
      ),
      title: null,
    };
  }

  /** Throws unless the project is there; `null`, no project, always is. */
  private async known(projectId: string | null): Promise<void> {
    if (projectId === null) return;
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
  }

  /**
   * Changes a chat's coding agent, mode, model, effort or auto-compact. Its
   * coding agent can change only until its conversation has started; the
   * rest reach a conversation already going.
   */
  async updateChat(sessionId: string, changes: ChatChanges): Promise<void> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) throw new SessionNotFoundError(sessionId);
    if (session.taskId !== null) throw new NotAChatError(sessionId);
    if (
      changes.agent !== undefined &&
      changes.agent !== session.agent &&
      session.agentSessionId !== null
    ) {
      throw new ChatStartedError(sessionId);
    }
    await this.sessionRepository.updateSession(sessionId, changes);
    await this.agentHost.findLiveSession(sessionId)?.applySettings();
  }

  /**
   * Deletes one of the project's chats with all its messages and the files
   * sent in it, stopping its turn first. What it changed stays: files, commits, branches, facts and
   * tags. A task's sessions can't be deleted this way.
   */
  async removeProjectSession(sessionId: string): Promise<void> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) throw new SessionNotFoundError(sessionId);
    if (session.taskId !== null) throw new NotAChatError(sessionId);
    await this.endSession(sessionId);
    await this.sentFileService.forgetFiles(sessionId);
    await this.sessionRepository.deleteSession(sessionId);
  }

  /**
   * Ends a named agent's conversation: its turn stops, its conversation is
   * let go, and it is marked cleared, so it is no longer its agent's. Its
   * log stays.
   */
  async clearSession(sessionId: string): Promise<void> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) throw new SessionNotFoundError(sessionId);
    await this.endSession(sessionId);
    await this.sessionRepository.updateSession(sessionId, {
      clearedAt: new Date(),
    });
  }

  /**
   * Stops the session's turn and lets its conversation go, so its agent
   * runs nothing for it anymore. Its log stays. One not running is left as
   * it is.
   */
  async endSession(sessionId: string): Promise<void> {
    const live = this.agentHost.findLiveSession(sessionId);
    if (!live) return;
    await live.stop();
    // What the stopped turn says last is saved first. An agent that doesn't
    // stop, or answer, is let go all the same.
    await atMost(END_WAIT_MS, live.afterTurn());
    await atMost(END_WAIT_MS, live.endConversation());
    this.agentHost.forget(sessionId);
  }

  /** Keeps what a named agent was told last of its rules and its task. */
  async keepTold(
    sessionId: string,
    told: Record<string, string>,
  ): Promise<void> {
    await this.sessionRepository.updateSession(sessionId, {told});
  }

  /** A new session of one of a task's named agents. */
  async createTaskSession(session: NewTaskSession): Promise<SessionState> {
    return this.stateOf(
      await this.sessionRepository.createSession({
        ...session,
        agent: session.agent ?? this.agentHost.agentId,
      }),
    );
  }

  /**
   * The task's story: where the board logs what happens to it, like its
   * moves and comments. Made the first time it's asked for.
   */
  async storyOf(task: {id: string; projectId: string}): Promise<SessionState> {
    const making = this.stories.get(task.id);
    if (making) return making;
    const story = (async () => {
      const sessions = await this.sessionRepository.listSessionsByTask(task.id);
      return this.stateOf(
        sessions.find(s => s.story) ??
          (await this.sessionRepository.createSession({
            projectId: task.projectId,
            taskId: task.id,
            story: true,
            agent: this.agentHost.agentId,
          })),
      );
    })().finally(() => this.stories.delete(task.id));
    this.stories.set(task.id, story);
    return story;
  }

  /** The named agent's session for the task. `null` if it has none yet. */
  async findAgentSession(
    agentId: string,
    taskId: string,
  ): Promise<SessionState | null> {
    const found = await this.sessionRepository.findAgentSession(
      agentId,
      taskId,
    );
    return found === null ? null : this.stateOf(found);
  }

  /** A task's sessions, oldest first. */
  async listTaskSessions(taskId: string): Promise<SessionState[]> {
    const sessions = await this.sessionRepository.listSessionsByTask(taskId);
    return sessions.map(session => this.stateOf(session));
  }

  /**
   * Everything logged for a work item, from every session that worked on
   * it, in the order it happened.
   */
  listWorkItemEvents(workItemId: string): Promise<SessionEventRecord[]> {
    return this.sessionEventRepository.listEventsByWorkItem(workItemId);
  }

  /**
   * Everything logged for a task, from all its sessions, in the order it
   * happened, each tool call with what it says (see withReading).
   */
  async listTaskEvents(taskId: string): Promise<SessionEventRecord[]> {
    const sessions = await this.sessionRepository.listSessionsByTask(taskId);
    const agents = new Map(sessions.map(s => [s.id, s.agent]));
    const events = await this.sessionEventRepository.listEventsByTask(taskId);
    return events.map(event =>
      withReading(event, agents.get(event.sessionId) ?? ''),
    );
  }

  /** What set off the session's turn running now; `null` when none is. */
  currentCause(sessionId: string): TurnCause | null {
    return this.agentHost.findLiveSession(sessionId)?.currentCause ?? null;
  }

  /** What set off the session's turn running now and those queued, in order. */
  causes(sessionId: string): TurnCause[] {
    return this.agentHost.findLiveSession(sessionId)?.causes ?? [];
  }

  /** From now on, what the session's turn logs is about this work item, or none. */
  workOn(sessionId: string, workItemId: string | null): void {
    this.agentHost.findLiveSession(sessionId)?.workOn(workItemId);
  }

  /** The work item that is on in the session's turn running now, if any. */
  currentItem(sessionId: string): string | null {
    return this.agentHost.findLiveSession(sessionId)?.currentItem ?? null;
  }

  async getSession(sessionId: string): Promise<SessionState> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) throw new SessionNotFoundError(sessionId);
    return this.stateOf(session);
  }

  /** The session's whole log, in order. */
  listEvents(sessionId: string): Promise<SessionEventRecord[]> {
    return this.sessionEventRepository.listEventsBySession(sessionId);
  }

  /**
   * The session's latest event of one of these types, read without the rest
   * of its log. `null` if it has none.
   */
  latestEvent(
    sessionId: string,
    types: readonly string[],
  ): Promise<SessionEventRecord | null> {
    return this.sessionEventRepository.getLatestEvent(sessionId, types);
  }

  /**
   * Gives the agent a prompt, and resolves when its turn ends. A session that
   * doesn't exist is refused with SessionNotFoundError.
   */
  send(
    sessionId: string,
    text: string,
    options?: SendOptions,
  ): Promise<StopReason> {
    return this.live(sessionId).send(text, options);
  }

  /**
   * Saves an event of tukod's own to the session's log, like a task moving,
   * tagged with the work item given, or the one its turn does. Watchers hear
   * it in order with the agent's.
   */
  async log(
    sessionId: string,
    type: string,
    data: unknown,
    workItemId?: string | null,
  ): Promise<SessionEventRecord> {
    if ((await this.sessionRepository.getSession(sessionId)) === null) {
      throw new SessionNotFoundError(sessionId);
    }
    return this.live(sessionId).log(type, data, workItemId);
  }

  /**
   * What fills the session's context window, read from its agent now, once
   * its turn and the prompts before it are done. The log keeps it as a
   * `context` event. `null` from an agent that can't say.
   */
  async readContext(sessionId: string): Promise<ContextReport | null> {
    if ((await this.sessionRepository.getSession(sessionId)) === null) {
      throw new SessionNotFoundError(sessionId);
    }
    return this.live(sessionId).readContext();
  }

  /** The context window as it was last read, and when; `null` if it never was. */
  async lastContext(
    sessionId: string,
  ): Promise<{report: ContextReport; at: Date} | null> {
    if ((await this.sessionRepository.getSession(sessionId)) === null) {
      throw new SessionNotFoundError(sessionId);
    }
    const events =
      await this.sessionEventRepository.listEventsBySession(sessionId);
    const last = events.findLast(event => event.type === 'context');
    return last
      ? {report: last.data as ContextReport, at: last.createdAt}
      : null;
  }

  /** Resolves once the session's turn running now has ended. */
  async afterTurn(sessionId: string): Promise<void> {
    await this.agentHost.findLiveSession(sessionId)?.afterTurn();
  }

  /**
   * Resolves once every turn that has ended has been told to the turn-end
   * listeners.
   */
  async told(): Promise<void> {
    while (this.telling.size > 0) await Promise.all(this.telling);
  }

  /** Stops the session's turn, and drops what was queued after it, or `only` some. */
  async stop(sessionId: string, only?: StopOnly): Promise<void> {
    await this.agentHost.findLiveSession(sessionId)?.stop(only);
  }

  /** Stops the session's turn, and gives it the queued prompt with this id next. */
  async sendQueuedNow(sessionId: string, promptId: string): Promise<void> {
    await this.agentHost.findLiveSession(sessionId)?.sendQueuedNow(promptId);
  }

  /** Drops the queued prompt with this id: the agent never gets it. */
  removeQueued(sessionId: string, promptId: string): void {
    this.agentHost.findLiveSession(sessionId)?.removeQueued(promptId);
  }

  /** Looks again at whether the session's held prompts still have to wait, or with none given, every session's. */
  checkHeld(sessionId?: string): void {
    const lives =
      sessionId === undefined
        ? this.agentHost.liveSessions()
        : [this.agentHost.findLiveSession(sessionId)];
    for (const live of lives) live?.checkHeld();
  }

  /** Stops every session's turn, and drops everything queued. */
  async stopAll(): Promise<void> {
    await Promise.all(this.agentHost.liveSessions().map(live => live.stop()));
  }

  /** Answers the permission question the session's turn is waiting on. */
  answerPermission(
    sessionId: string,
    toolCallId: string,
    decision: PermissionDecision,
  ): void {
    const live = this.agentHost.findLiveSession(sessionId);
    if (!live) throw new PermissionRequestNotFoundError(toolCallId);
    live.answerPermission(toolCallId, decision);
  }

  /** See LiveSession.watch. */
  watch(sessionId: string, watcher: Watcher, afterSeq?: number): () => void {
    return this.live(sessionId).watch(watcher, afterSeq);
  }

  /** Calls `listener` each time any session's status changes, until it is stopped. */
  onStatus(listener: StatusListener): () => void {
    this.statusListeners.add(listener);
    return () => {
      this.statusListeners.delete(listener);
    };
  }

  /** Calls `listener` as each turn starts, before the agent hears the prompt. */
  onTurnStart(listener: TurnStartListener): () => void {
    this.turnStartListeners.add(listener);
    return () => {
      this.turnStartListeners.delete(listener);
    };
  }

  /** Calls `listener` as each turn ends, however it ended. */
  onTurnEnd(listener: TurnEndListener): () => void {
    this.turnEndListeners.add(listener);
    return () => {
      this.turnEndListeners.delete(listener);
    };
  }

  private live(sessionId: string): LiveSession {
    return this.agentHost.liveSession(
      sessionId,
      () =>
        new LiveSession(sessionId, {
          agentHost: this.agentHost,
          sessionScopes: this.sessionScopes,
          sessionRepository: this.sessionRepository,
          sessionEventRepository: this.sessionEventRepository,
          onStatus: status => {
            for (const listener of this.statusListeners) {
              listener(sessionId, status);
            }
          },
          turnHooks: {
            before: async (id, workItemId) => {
              const session = await this.sessionRepository.getSession(id);
              if (session === null) return;
              for (const listener of this.turnStartListeners) {
                await listener(session, workItemId).catch(() => {});
              }
            },
            after: (id, workItemId, end) => {
              const telling: Promise<void> = this.sessionRepository
                .getSession(id)
                .then(session => {
                  if (session === null) return;
                  for (const listener of this.turnEndListeners) {
                    listener(session, workItemId, end);
                  }
                })
                .catch(() => {})
                .finally(() => this.telling.delete(telling));
              this.telling.add(telling);
            },
          },
        }),
    );
  }

  private stateOf(record: SessionRecord): SessionState {
    const live = this.agentHost.findLiveSession(record.id);
    return {...record, ...(live?.status ?? IDLE)};
  }
}

/** Resolves once `work` is over, or after `ms` if it still isn't. */
async function atMost(ms: number, work: Promise<void>): Promise<void> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const waited = new Promise<void>(resolve => {
    timer = setTimeout(resolve, ms);
  });
  try {
    await Promise.race([work, waited]);
  } finally {
    clearTimeout(timer);
  }
}
