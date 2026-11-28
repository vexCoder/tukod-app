import type {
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

const IDLE: StatusUpdate = {status: 'idle', queued: []};

/**
 * Conversations with an agent, kept across restarts. It holds nothing
 * itself: what is saved is in the repositories, and what a session is doing
 * now is its LiveSession, kept by the agent host. A session belongs to its
 * project, and maybe to one of its work items, and runs with the options its
 * scope gives it.
 */
export class SessionService {
  private readonly projectRepository: ProjectRepository;
  private readonly sessionScopes: SessionScopes;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionEventRepository: SessionEventRepository;
  private readonly agentHost: AgentHost<LiveSession>;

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

  /** The project's own session, made the first time it is asked for. */
  async getProjectSession(projectId: string): Promise<SessionState> {
    const found = await this.sessionRepository.getSessionByProject(projectId);
    if (found !== null) return this.stateOf(found);
    if ((await this.projectRepository.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    return this.stateOf(
      await this.sessionRepository.createSession({
        projectId,
        workItemId: null,
        agent: this.agentHost.agentId,
      }),
    );
  }

  /** A new session for one of the project's work items. */
  async createWorkItemSession(
    projectId: string,
    workItemId: string,
  ): Promise<SessionState> {
    return this.stateOf(
      await this.sessionRepository.createSession({
        projectId,
        workItemId,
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

  private live(sessionId: string): LiveSession {
    return this.agentHost.liveSession(
      sessionId,
      () =>
        new LiveSession(sessionId, {
          agentHost: this.agentHost,
          sessionScopes: this.sessionScopes,
          sessionRepository: this.sessionRepository,
          sessionEventRepository: this.sessionEventRepository,
        }),
    );
  }

  private stateOf(record: SessionRecord): SessionState {
    const live = this.agentHost.findLiveSession(record.id);
    return {...record, ...(live?.status ?? IDLE)};
  }
}
