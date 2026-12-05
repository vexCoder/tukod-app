import type {
  ProjectRepository,
  SessionRepository,
  TaskRepository,
  WorkflowAgentRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {SessionService} from './session.service';

export interface RunningSessionServiceDeps {
  sessionService: Pick<SessionService, 'onStatus' | 'currentItem'>;
  sessionRepository: SessionRepository;
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  workflowAgentRepository: WorkflowAgentRepository;
}

/** A session running a turn or waiting on its person, and what it is. */
export interface RunningSession {
  sessionId: string;
  status: 'working' | 'waiting';
  /** The project it is in; `null` for a chat with no project. */
  project: {id: string; key: string; name: string} | null;
  /** The task its named agent works on, like TUK-12; `null` for a chat. */
  task: {id: string; key: string} | null;
  /** Its named agent's name; `null` for a chat, or once the agent is gone. */
  agent: string | null;
  /** The work item it works on now, by number; `null` when none. */
  workItem: number | null;
}

/** Hears the running sessions as they are after each change. */
export type RunningWatcher = (sessions: RunningSession[]) => void;

/**
 * The sessions running in every project: each one working or waiting on its
 * person, newest first. A session keeps its place while it runs, and leaves
 * when it goes idle.
 */
export class RunningSessionService {
  private readonly sessionService: RunningSessionServiceDeps['sessionService'];
  private readonly sessionRepository: SessionRepository;
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly workflowAgentRepository: WorkflowAgentRepository;
  /** By when each started running: a Map keeps the order it was set in. */
  private readonly running = new Map<string, RunningSession['status']>();
  private readonly changeListeners = new Set<() => void>();

  constructor({
    sessionService,
    sessionRepository,
    projectRepository,
    taskRepository,
    workItemRepository,
    workflowAgentRepository,
  }: RunningSessionServiceDeps) {
    this.sessionService = sessionService;
    this.sessionRepository = sessionRepository;
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.workflowAgentRepository = workflowAgentRepository;
  }

  /** Starts hearing sessions' statuses, until it is stopped. */
  listen(): () => void {
    return this.sessionService.onStatus((sessionId, {status}) => {
      if (status === 'idle') {
        this.running.delete(sessionId);
      } else {
        this.running.set(sessionId, status);
      }
      for (const listener of this.changeListeners) listener();
    });
  }

  /** Every running session, newest first. One deleted since is left out. */
  async listRunning(): Promise<RunningSession[]> {
    const described = await Promise.all(
      [...this.running]
        .reverse()
        .map(([sessionId, status]) => this.describe(sessionId, status)),
    );
    return described.filter(s => s !== null);
  }

  /**
   * Calls `watcher` with the running sessions now, then after each change,
   * one call at a time, until it is stopped.
   */
  watchRunning(watcher: RunningWatcher): () => void {
    let watching = true;
    let queued = false;
    let reading = Promise.resolve();
    const reread = () => {
      if (queued) return;
      queued = true;
      reading = reading
        .then(async () => {
          queued = false;
          if (!watching) return;
          const sessions = await this.listRunning();
          if (watching) watcher(sessions);
        })
        .catch(() => {});
    };
    this.changeListeners.add(reread);
    reread();
    return () => {
      watching = false;
      this.changeListeners.delete(reread);
    };
  }

  private async describe(
    sessionId: string,
    status: RunningSession['status'],
  ): Promise<RunningSession | null> {
    const session = await this.sessionRepository.getSession(sessionId);
    if (session === null) return null;
    const project =
      session.projectId === null
        ? null
        : await this.projectRepository.getProject(session.projectId);
    if (session.projectId !== null && project === null) return null;
    const task =
      session.taskId === null
        ? null
        : await this.taskRepository.getTask(session.taskId);
    const agent =
      session.agentId === null
        ? null
        : await this.workflowAgentRepository.getAgent(session.agentId);
    // A column's agent works on whichever item its turn is for.
    const itemId =
      session.workItemId ?? this.sessionService.currentItem(sessionId);
    const item =
      itemId === null
        ? null
        : await this.workItemRepository.getWorkItem(itemId);
    return {
      sessionId,
      status,
      project:
        project === null
          ? null
          : {id: project.id, key: project.key, name: project.name},
      task:
        task === null || project === null
          ? null
          : {id: task.id, key: `${project.key}-${task.number}`},
      agent: agent?.name ?? null,
      workItem: item?.number ?? null,
    };
  }
}
