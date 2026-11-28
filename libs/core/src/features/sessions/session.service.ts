import type {PermissionDecision, StopReason} from '@tukod/infra-agent';
import type {
  SessionEventRecord,
  SessionEventRepository,
  SessionRecord,
  SessionRepository,
} from '@tukod/infra-db';
import {ProjectNotFoundError, type ProjectService} from '../projects';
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

export interface SessionServiceDeps {
  projectService: ProjectService;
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
 * now is its LiveSession, kept by the agent host. A session runs with the
 * options of what it belongs to: today, always its project.
 */
export class SessionService {
  private readonly projectService: ProjectService;
  private readonly sessionRepository: SessionRepository;
  private readonly sessionEventRepository: SessionEventRepository;
  private readonly agentHost: AgentHost<LiveSession>;

  constructor({
    projectService,
    sessionRepository,
    sessionEventRepository,
    agentHost,
  }: SessionServiceDeps) {
    this.projectService = projectService;
    this.sessionRepository = sessionRepository;
    this.sessionEventRepository = sessionEventRepository;
    this.agentHost = agentHost;
  }

  /** The project's own session, made the first time it is asked for. */
  async getProjectSession(projectId: string): Promise<SessionState> {
    const found = await this.sessionRepository.getSessionByProject(projectId);
    if (found !== null) return this.stateOf(found);
    if ((await this.projectService.getProject(projectId)) === null) {
      throw new ProjectNotFoundError(projectId);
    }
    return this.stateOf(
      await this.sessionRepository.createSession({
        projectId,
        agent: this.agentHost.agentId,
        createdAt: new Date(),
      }),
    );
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
          projectService: this.projectService,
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
