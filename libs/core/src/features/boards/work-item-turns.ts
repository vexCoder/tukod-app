import type {
  TaskRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {SessionService} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorktreeService} from '../tasks/worktree.service';
import {
  NotAnAgentSessionError,
  OtherWorkItemOnError,
  WhichWorkItemError,
  WorkItemOffError,
} from './board.errors';
import type {BoardEvents} from './board-events';
import type {Locks} from './locks';

export interface WorkItemTurnsDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  worktreeService: WorktreeService;
  boardEvents: BoardEvents;
  locks: Locks;
}

/** A work item an agent has on, and whose session turned it on. */
export interface WorkItemOn {
  item: WorkItemRecord;
  /** `null` if its session isn't known. */
  sessionId: string | null;
}

/** What turning a work item off came to. */
export interface TurnedOff {
  item: WorkItemRecord;
  /** What was asked to change in it since it was turned on: it isn't done. */
  asked: string | null;
}

/**
 * Work items being turned on and off by the agents that do them. The task's
 * folder is kept as it was at each, so what changed in between is the work
 * item's. Only one of a task's can be on at a time: they share its folder.
 */
export class WorkItemTurns {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly worktreeService: WorktreeService;
  private readonly boardEvents: BoardEvents;
  private readonly locks: Locks;
  /** Sessions that got the task's work further since they were last asked. */
  private readonly movers = new Set<string>();

  constructor({
    taskRepository,
    workItemRepository,
    sessionService,
    worktreeService,
    boardEvents,
    locks,
  }: WorkItemTurnsDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.sessionService = sessionService;
    this.worktreeService = worktreeService;
    this.boardEvents = boardEvents;
    this.locks = locks;
  }

  /**
   * An agent turns one of its task's work items on. One that is on already
   * stays so; while another is, it is refused. A done one is done again.
   */
  start(
    sessionId: string,
    number: number,
    agent: string,
  ): Promise<WorkItemRecord> {
    return this.inTask(sessionId, async taskId => {
      const item = await this.item(taskId, number);
      const on = await this.on(taskId);
      if (on && on.item.id !== item.id) {
        throw new OtherWorkItemOnError(on.item.number);
      }
      if (!on) {
        await this.worktreeService.itemStarted(item);
        await this.workItemRepository.updateWorkItem(item.id, {
          status: 'active',
        });
      }
      if (on?.sessionId !== sessionId) {
        await this.log(taskId, 'item_started', item, {
          agent,
          sessionId,
          request: item.request,
        });
      }
      this.sessionService.workOn(sessionId, item.id);
      return {...item, status: 'active'};
    });
  }

  /**
   * An agent turns a work item off: it is done, with a note of what was done
   * for the ones after it. Asked to change since it was turned on, it isn't:
   * it is to do again. Without a number, the one that is on.
   */
  finish(sessionId: string, note: string, number?: number): Promise<TurnedOff> {
    return this.inTask(sessionId, async taskId => {
      const on = await this.on(taskId);
      if (number === undefined && !on) throw new WhichWorkItemError();
      const item =
        number === undefined || number === on?.item.number
          ? on?.item
          : undefined;
      if (!on || !item) throw new WorkItemOffError(number as number);
      const started = await this.lastStart(taskId);
      // Without its snapshot it is done all the same: only its diff misses it.
      await this.worktreeService.itemStopped(item).catch(() => {});
      const again = item.request !== null && started?.request !== item.request;
      const outcome = note.trim();
      await this.workItemRepository.updateWorkItem(item.id, {
        outcome,
        ...(again ? {status: 'todo'} : {status: 'done', request: null}),
      });
      if (!again) {
        this.gotFurther(sessionId);
        await this.log(taskId, 'item_finished', item, {outcome});
      }
      this.sessionService.workOn(sessionId, null);
      this.boardEvents.changed(taskId);
      return {item, asked: again ? item.request : null};
    });
  }

  /**
   * Turns off what is on, as it is: it is to do again, and its changes stay.
   * With a session, only if that session turned it on. Resolves with it, or
   * `null` if nothing was.
   */
  async stop(
    taskId: string,
    sessionId?: string,
  ): Promise<WorkItemRecord | null> {
    return this.locks.run(itemsLock(taskId), async () => {
      const on = await this.on(taskId);
      if (!on) return null;
      if (sessionId !== undefined && on.sessionId !== sessionId) return null;
      await this.worktreeService.itemStopped(on.item).catch(() => {});
      await this.workItemRepository.updateWorkItem(on.item.id, {
        status: 'todo',
      });
      this.boardEvents.changed(taskId);
      return on.item;
    });
  }

  /** The task's work item that is on. `null` if none is. */
  async on(taskId: string): Promise<WorkItemOn | null> {
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    const item = items.find(i => i.status === 'active');
    if (!item) return null;
    return {item, sessionId: (await this.lastStart(taskId))?.sessionId ?? null};
  }

  /** The named agent that last did the work item, by id. `null` if none did. */
  async doerOf(item: WorkItemRecord): Promise<string | null> {
    const events = await this.sessionService.listWorkItemEvents(item.id);
    const last = events.findLast(event => event.type === 'item_started');
    const sessionId = (last?.data as {sessionId?: unknown} | undefined)
      ?.sessionId;
    if (typeof sessionId !== 'string') return null;
    const session = await this.sessionService
      .getSession(sessionId)
      .catch(() => null);
    return session?.agentId ?? null;
  }

  /** The session got the task's work further: it finished some, or asked for more. */
  gotFurther(sessionId: string): void {
    this.movers.add(sessionId);
  }

  /** Whether the session got the task's work further since this was last asked. */
  tookFurther(sessionId: string): boolean {
    return this.movers.delete(sessionId);
  }

  /** Who last turned one of the task's on, and what it was asked to change. */
  private async lastStart(
    taskId: string,
  ): Promise<{sessionId: string | null; request: string | null} | null> {
    const story = await this.story(taskId);
    const last = await this.sessionService.latestEvent(story.id, [
      'item_started',
    ]);
    if (last === null) return null;
    const {sessionId, request} = (last.data ?? {}) as Record<string, unknown>;
    return {
      sessionId: typeof sessionId === 'string' ? sessionId : null,
      request: typeof request === 'string' ? request : null,
    };
  }

  private async inTask<T>(
    sessionId: string,
    work: (taskId: string) => Promise<T>,
  ): Promise<T> {
    const {taskId} = await this.sessionService.getSession(sessionId);
    if (taskId === null) throw new NotAnAgentSessionError(sessionId);
    return this.locks.run(itemsLock(taskId), () => work(taskId));
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }

  private async story(taskId: string) {
    const task = await this.taskRepository.getTask(taskId);
    if (task === null) throw new TaskNotFoundError(taskId);
    return this.sessionService.storyOf(task);
  }

  private async log(
    taskId: string,
    type: string,
    {id, number, title}: WorkItemRecord,
    data: Record<string, unknown>,
  ): Promise<void> {
    const story = await this.story(taskId);
    await this.sessionService.log(story.id, type, {number, title, ...data}, id);
    this.boardEvents.changed(taskId);
  }
}

/** A task's work items are turned on and off one after another. */
const itemsLock = (taskId: string) => `items:${taskId}`;
