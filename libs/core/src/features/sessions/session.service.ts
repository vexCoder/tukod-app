import type {
  ContextReport,
  PermissionDecision,
  SessionOptions,
  StopReason,
} from '@tukod/infra-agent';
import type {
  ProjectRepository,
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {AgentHost} from './agent-host';
import {
  LiveSession,
  type SendOptions,
  type StatusUpdate,
  type Watcher,
} from './live-session';
import {
  NotAChatError,
  PermissionRequestNotFoundError,
  SessionNotFoundError,
} from './session.errors';

/** How each session starts, by what it belongs to: a project or a work item. */
export interface SessionScopes {
  sessionOptions(session: SessionRecord): Promise<SessionOptions>;
}

export interface SessionServiceDeps {
  projectRepository: ProjectRepository;
  sessionScopes: SessionScopes;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  agentHost: AgentHost<LiveSession>;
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

/**
 * Conversations with an agent, kept across restarts. It holds nothing
 * itself: what is saved is in the repositories, and what a session is doing
 * now is its LiveSession, kept by the agent host. A session belongs to its
 * project: it is one of the project's chats, or one a work item's agent works
 * in, maybe tied to a column. It runs with the options its scope gives it.
 */
export class SessionService {
  private readonly projectRepository: ProjectRepository;
  private readonly sessionScopes: SessionScopes;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionEventRepository: SessionEventRepository;
  private readonly agentHost: AgentHost<LiveSession>;
  private readonly statusListeners = new Set<StatusListener>();

  constructor({
    projectRepository,
    sessionScopes,
    sessionRepository,
    sessionEventRepository,
    agentHost,
  }: SessionServiceDeps) {
    this.projectRepository = projectRepository;
    this.sessionScopes = sessionScopes;
    this.sessionRepository = sessionRepository;
    this.sessionEventRepository = sessionEventRepository;
    this.agentHost = agentHost;
  }

  /** The project's latest chat, made the first time one is asked for. */
  async getProjectSession(projectId: string): Promise<ChatState> {
    const chats = await this.listProjectSessions(projectId);
    return chats.at(-1) ?? this.createProjectSession(projectId);
  }

  /**
   * The project's chats, oldest first, each named by its first message. Its
   * work items' sessions aren't among them.
   */
  async listProjectSessions(projectId: string): Promise<ChatState[]> {
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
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

  /** A new chat with the project's agent, untitled until its first message. */
  async createProjectSession(projectId: string): Promise<ChatState> {
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    return {
      ...this.stateOf(
        await this.sessionRepository.createSession({
          projectId,
          workItemId: null,
          agent: this.agentHost.agentId,
        }),
      ),
      title: null,
    };
  }

  /**
   * Deletes one of the project's chats with all its messages, stopping its
   * turn first. What it changed stays: files, commits, branches, facts and
   * tags. A work item's sessions can't be deleted this way.
   */
  async removeProjectSession(sessionId: string): Promise<void> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) throw new SessionNotFoundError(sessionId);
    if (session.workItemId !== null) throw new NotAChatError(sessionId);
    await this.agentHost.findLiveSession(sessionId)?.stop();
    this.agentHost.forget(sessionId);
    await this.sessionRepository.deleteSession(sessionId);
  }

  /**
   * A new session for one of the project's work items: its own, or, given a
   * column, one that column keeps or starts for it.
   */
  async createWorkItemSession(
    projectId: string,
    workItemId: string,
    columnId: string | null = null,
  ): Promise<SessionState> {
    return this.stateOf(
      await this.sessionRepository.createSession({
        projectId,
        workItemId,
        columnId,
        agent: this.agentHost.agentId,
      }),
    );
  }

  /** A work item's sessions, oldest first. */
  async listWorkItemSessions(workItemId: string): Promise<SessionState[]> {
    const sessions =
      await this.sessionRepository.listSessionsByWorkItem(workItemId);
    return sessions.map(session => this.stateOf(session));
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
   * Saves an event of tukod's own to the session's log, like a work item
   * moving. Watchers hear it in order with the agent's.
   */
  async log(
    sessionId: string,
    type: string,
    data: unknown,
  ): Promise<SessionEventRecord> {
    if ((await this.sessionRepository.getSession(sessionId)) === null) {
      throw new SessionNotFoundError(sessionId);
    }
    return this.live(sessionId).log(type, data);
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

  /** Stops the session's turn, and drops what was queued after it. */
  async stop(sessionId: string): Promise<void> {
    await this.agentHost.findLiveSession(sessionId)?.stop();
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
        }),
    );
  }

  private stateOf(record: SessionRecord): SessionState {
    const live = this.agentHost.findLiveSession(record.id);
    return {...record, ...(live?.status ?? IDLE)};
  }
}
