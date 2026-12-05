import type {PromptImage} from '@tukod/infra-agent';
import type {
  HeldSend,
  TaskRepository,
  TestCaseRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {SessionService, SessionState} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {
  BlankCommentError,
  NoMoveThereError,
  NotAnAgentSessionError,
  WhichWorkItemError,
} from './board.errors';
import type {GraphRunner, MoveOutcome, Mover} from './graph-runner';

export interface BoardServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  workflowService: WorkflowService;
  sessionService: SessionService;
  agentSessionService: AgentSessionService;
  graphRunner: GraphRunner;
  boardEvents: BoardEvents;
}

export interface StartResult {
  number: number;
  /** It left the column it was in. */
  started: boolean;
  /** Why it didn't start. */
  reason: string | null;
}

/**
 * What last went wrong with a work item: a move refused, an agent stuck, or
 * a loop the workflow stopped. A move after it clears it.
 */
export interface WorkItemFailure {
  message: string;
  /** When it went wrong. */
  at: Date;
}

/** How many of a work item's test cases are marked passed, of how many. */
export interface TestCount {
  passed: number;
  total: number;
}

/**
 * A work item on its board: the sessions of the named agents working on it,
 * oldest first; what last went wrong, if anything; its test cases' count;
 * and what a stopped loop holds back, if one did.
 */
export type BoardWorkItem = WorkItemRecord & {
  sessions: SessionState[];
  failure: WorkItemFailure | null;
  tests: TestCount;
  held: HeldSend | null;
};

/** The events a work item's failure is read from, latest first; a move clears it. */
const FAILURE_EVENTS = new Set([
  'move_refused',
  'turn_stuck',
  'loop_stopped',
  'moved',
  'prompt',
]);

/**
 * A task's board: its work items, where they are, and what the person and
 * the agents do with them. The workflow decides what happens; the person
 * can always drag a work item anywhere its Before item moved chains allow.
 */
export class BoardService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly workflowService: WorkflowService;
  private readonly sessionService: SessionService;
  private readonly agentSessionService: AgentSessionService;
  private readonly graphRunner: GraphRunner;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    workItemRepository,
    testCaseRepository,
    workflowService,
    sessionService,
    agentSessionService,
    graphRunner,
    boardEvents,
  }: BoardServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.workflowService = workflowService;
    this.sessionService = sessionService;
    this.agentSessionService = agentSessionService;
    this.graphRunner = graphRunner;
    this.boardEvents = boardEvents;
  }

  /**
   * The task's work items by number, each with its named agents' sessions,
   * what last went wrong, its test cases' count and what a stopped loop
   * holds back.
   */
  async listWorkItems(taskId: string): Promise<BoardWorkItem[]> {
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    return Promise.all(
      items.map(async item => {
        const sessions = (
          await this.sessionService.listWorkItemSessions(item.id)
        ).filter(s => s.agentId !== null && s.clearedAt === null);
        const cases = await this.testCaseRepository.listTestCasesByWorkItem(
          item.id,
        );
        return {
          ...item,
          sessions,
          failure: await this.failureOf(item),
          tests: {
            passed: cases.filter(c => c.status === 'passed').length,
            total: cases.length,
          },
          held: item.heldSend,
        };
      }),
    );
  }

  /**
   * Calls `watcher` with the task's work items now, and again each time one
   * changes: it is added, edited, moved or removed, its test cases change,
   * or one of its agents starts or stops. Changes close together are read
   * once.
   */
  watchBoard(
    taskId: string,
    watcher: (items: BoardWorkItem[]) => void,
  ): () => void {
    let watching = true;
    let queued = false;
    let reading: Promise<void> = Promise.resolve();
    const reread = () => {
      if (queued) return;
      queued = true;
      reading = reading
        .then(async () => {
          queued = false;
          if (!watching) return;
          const items = await this.listWorkItems(taskId);
          if (watching) watcher(items);
        })
        // A task deleted while it is watched has nothing more to tell.
        .catch(() => {});
    };
    const stopBoard = this.boardEvents.watch(taskId, reread);
    const stopStatus = this.sessionService.onStatus(sessionId => {
      this.sessionService.getSession(sessionId).then(
        session => {
          if (session.taskId === taskId) reread();
        },
        () => {},
      );
    });
    reread();
    return () => {
      watching = false;
      stopBoard();
      stopStatus();
    };
  }

  /**
   * Moves a work item to a column, by its name or id, for the person. The
   * workflow's Before item moved chains may refuse it.
   */
  async moveWorkItem(
    taskId: string,
    number: number,
    to: string,
    by: Mover = 'person',
  ): Promise<MoveOutcome> {
    const item = await this.item(taskId, number);
    const columns = await this.workflowService.listBoardColumns(taskId);
    const wanted = to.trim().toLowerCase();
    const column = columns.find(
      c => c.id === to || c.name.toLowerCase() === wanted,
    );
    if (!column) {
      throw new NoMoveThereError(
        number,
        to.trim(),
        columns.map(c => c.name),
      );
    }
    if (by === 'person') await this.graphRunner.personActed(item.id);
    return this.graphRunner.moveItem(item, column.id, by);
  }

  /**
   * Why each of the board's columns would refuse the work item if the
   * person moved it there, by column id: `null` where it wouldn't.
   */
  async moveChecks(
    taskId: string,
    number: number,
  ): Promise<Record<string, string | null>> {
    const item = await this.item(taskId, number);
    return this.graphRunner.refusals(item, 'person');
  }

  /**
   * The person presses Start for these work items: each one's Start chains
   * run, one after another, and their agents then work at the same time.
   */
  async startWorkItems(
    taskId: string,
    numbers: number[],
  ): Promise<StartResult[]> {
    const items = [];
    for (const number of new Set(numbers)) {
      items.push(await this.item(taskId, number));
    }
    const results: StartResult[] = [];
    for (const item of items) {
      await this.graphRunner.personActed(item.id);
      await this.graphRunner.fire(taskId, 'start', {item});
      const now = await this.workItemRepository.getWorkItem(item.id);
      const started = now !== null && now.columnId !== item.columnId;
      results.push({
        number: item.number,
        started,
        reason: started ? null : 'Nothing in the workflow moved it.',
      });
    }
    return results;
  }

  /**
   * The person comments on a work item: it's in its story, and the
   * workflow's On comment added chains get it. Pictures on it go with it,
   * and a comment may be pictures only.
   */
  async commentOnWorkItem(
    taskId: string,
    number: number,
    text: string,
    images: PromptImage[] = [],
  ): Promise<void> {
    const said = text.trim();
    if (said === '' && images.length === 0) throw new BlankCommentError();
    const item = await this.item(taskId, number);
    await this.graphRunner.personActed(item.id);
    const story = await this.agentSessionService.storyOf(item);
    await this.sessionService.log(story.id, 'comment', {
      text: said,
      ...(images.length > 0 && {images}),
    });
    this.boardEvents.changed(taskId);
    await this.graphRunner.fire(taskId, 'comment_added', {
      item,
      values: {comment: said},
      images,
    });
  }

  /**
   * A named agent says it's done with a work item, with a note of what it
   * did. The note is the work item's outcome, for the ones after it. The
   * agent's own work item unless it names one.
   */
  async finishWorkItem(
    sessionId: string,
    note: string,
    number?: number,
  ): Promise<WorkItemRecord> {
    const session = await this.sessionService.getSession(sessionId);
    if (session.taskId === null) throw new NotAnAgentSessionError(sessionId);
    // An agent of the whole task finishes the work item its turn is about.
    const ownId =
      session.workItemId ?? this.sessionService.currentItem(sessionId);
    const item =
      number === undefined
        ? ownId === null
          ? null
          : await this.workItemRepository.getWorkItem(ownId)
        : await this.item(session.taskId, number);
    if (item === null) throw new WhichWorkItemError();
    const outcome = note.trim();
    await this.workItemRepository.updateWorkItem(item.id, {outcome});
    await this.sessionService.log(sessionId, 'finished', {outcome}, item.id);
    this.boardEvents.changed(item.taskId);
    return item;
  }

  /** Sends what a stopped loop held back for the work item, and lets it go on. */
  async keepGoing(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    await this.graphRunner.keepGoing(item.id);
  }

  /** Drops what a stopped loop held back for the work item. */
  async stopHere(taskId: string, number: number): Promise<void> {
    const item = await this.item(taskId, number);
    await this.graphRunner.stopHere(item.id);
  }

  /** What last went wrong with the work item, unless something moved it on since. */
  private async failureOf(
    item: WorkItemRecord,
  ): Promise<WorkItemFailure | null> {
    if (item.heldSend !== null) {
      return {
        message: 'The workflow stopped a loop. Keep going?',
        at: new Date(item.heldSend.at),
      };
    }
    const events = await this.sessionService.listWorkItemEvents(item.id);
    const last = events.findLast(e => FAILURE_EVENTS.has(e.type));
    if (!last || last.type === 'moved' || last.type === 'prompt') return null;
    const {message, to} = (last.data ?? {}) as {
      message?: unknown;
      to?: unknown;
    };
    const said =
      typeof message === 'string' ? message : 'The workflow stopped a loop.';
    return {
      message:
        last.type === 'move_refused' && typeof to === 'string'
          ? `Move to ${to} refused: ${said}`
          : said,
      at: last.createdAt,
    };
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }
}
