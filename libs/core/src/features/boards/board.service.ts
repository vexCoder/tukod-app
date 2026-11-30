import type {
  ColumnRecord,
  TaskRepository,
  TestCaseRepository,
  TransitionRecord,
  WorkflowAction,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {PromptSource} from '../sessions/live-session';
import type {SessionService, SessionState} from '../sessions/session.service';
import {TaskNotFoundError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import {
  NoBoardError,
  TransitionNotFoundError,
} from '../workflows/workflow.errors';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {ActionService, CheckRun} from './action.service';
import type {BoardEvents} from './board-events';
import {
  BlankCommentError,
  FormRequiredError,
  NoMoveThereError,
  NotAWorkItemSessionError,
  NotInColumnError,
  NotManualTransitionError,
} from './board.errors';
import type {Locks} from './locks';

export interface BoardServiceDeps {
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  workflowService: WorkflowService;
  actionService: ActionService;
  sessionService: SessionService;
  locks: Locks;
  boardEvents: BoardEvents;
}

/** Who moved a work item: the person, its agent finishing, or the board itself. */
export type Mover = 'person' | 'agent' | 'auto';

/** An action that failed, and why. */
export interface ActionFailure {
  action: WorkflowAction['type'];
  message: string;
  /** The check, if the action ran one. */
  check?: CheckRun;
}

export interface MoveResult {
  /** Whether it went along the transition. */
  moved: boolean;
  /** The column it is in now. */
  columnId: string | null;
  /**
   * What refused the move, if it didn't move; or what failed once it had,
   * which stops the actions after it.
   */
  failure: ActionFailure | null;
}

export interface StartResult {
  number: number;
  started: boolean;
  /** Why it didn't start, or what failed once it had. */
  reason: string | null;
}

export interface FinishResult {
  /** The column it moves to once the agent's turn ends. `null` if it stays. */
  next: string | null;
  /** The check that refused the move, if one did. */
  failure: ActionFailure | null;
  /** The checks that ran, in order. */
  checks: CheckRun[];
}

/**
 * What went wrong with a work item's last move: the board refused it, or an
 * action failed once it had moved. A move after it clears it.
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
 * A work item on its board, with the sessions its agents work in, oldest
 * first; what went wrong with its last move, if anything; and its test
 * cases' count.
 */
export type BoardWorkItem = WorkItemRecord & {
  sessions: SessionState[];
  failure: WorkItemFailure | null;
  tests: TestCount;
};

/**
 * The events of a work item's story its failure is read from: the latest
 * refusal or failed action, unless a move came after it.
 */
const FAILURE_EVENTS = ['move_refused', 'action_failed', 'moved'];

/** How many `auto` transitions one move can follow, one after another. */
const MOST_AUTO_MOVES = 10;

/**
 * Moves work items along their task's board. A move goes along a transition:
 * its `before` actions are checks, and the column's `onLeave` actions run
 * next; if any fails, the work item stays. Then it moves, and the
 * transition's `after` actions and the new column's `onEnter` actions run,
 * the first failure stopping the rest. A work item entering an agent column
 * gets that column's prompt, in the session the column says: the work
 * item's own, one the column keeps for it, or a new one each time. From
 * there, an `auto` transition is followed at once.
 *
 * What happens is logged in the work item's own session, so it reads as one
 * story with what its agents did.
 */
export class BoardService {
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly workflowService: WorkflowService;
  private readonly actionService: ActionService;
  private readonly sessionService: SessionService;
  private readonly locks: Locks;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    workItemRepository,
    testCaseRepository,
    workflowService,
    actionService,
    sessionService,
    locks,
    boardEvents,
  }: BoardServiceDeps) {
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.workflowService = workflowService;
    this.actionService = actionService;
    this.sessionService = sessionService;
    this.locks = locks;
    this.boardEvents = boardEvents;
  }

  /**
   * The task's work items by number, each with its sessions, what went
   * wrong with its last move, and its test cases' count.
   */
  async listWorkItems(taskId: string): Promise<BoardWorkItem[]> {
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    const items = await this.workItemRepository.listWorkItemsByTask(taskId);
    return Promise.all(
      items.map(async item => {
        const sessions = await this.sessionService.listWorkItemSessions(
          item.id,
        );
        const cases = await this.testCaseRepository.listTestCasesByWorkItem(
          item.id,
        );
        return {
          ...item,
          sessions,
          failure: await this.failureOf(sessions),
          tests: {
            passed: cases.filter(c => c.status === 'passed').length,
            total: cases.length,
          },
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
      this.taskOfSession(sessionId).then(
        id => {
          if (id === taskId) reread();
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
   * The person moves a work item along a manual transition out of its column.
   * A transition with a form needs it filled in.
   */
  async moveWorkItem(
    taskId: string,
    number: number,
    transitionId: string,
    form?: string,
  ): Promise<MoveResult> {
    const item = await this.item(taskId, number);
    const board = await this.board(taskId);
    const transition = board.transitions.find(t => t.id === transitionId);
    if (!transition) throw new TransitionNotFoundError(transitionId);
    if (transition.trigger !== 'manual') {
      throw new NotManualTransitionError(transition.name);
    }
    if (transition.formLabel !== null && !form?.trim()) {
      throw new FormRequiredError(transition.formLabel);
    }
    return this.locks.run(item.id, () =>
      this.follow(item.id, transition.id, 'person', {form: form?.trim()}),
    );
  }

  /**
   * The person moves a work item to the column with this name, along the
   * manual transition that leads there from its column. When none does, it is
   * refused, saying where the work item can go instead.
   */
  async moveWorkItemTo(
    taskId: string,
    number: number,
    to: string,
    form?: string,
  ): Promise<MoveResult> {
    const item = await this.item(taskId, number);
    const board = await this.board(taskId);
    const from = board.columns.find(c => c.id === item.columnId);
    const ways = board.transitions.filter(
      t => t.fromColumnId === from?.id && t.trigger === 'manual',
    );
    const name = to.trim();
    const way = ways.find(
      t =>
        this.column(board, t.toColumnId).name.toLowerCase() ===
        name.toLowerCase(),
    );
    if (!way) {
      throw new NoMoveThereError(
        number,
        from?.name ?? null,
        name,
        ways.map(t => moveText(board, t)),
      );
    }
    return this.moveWorkItem(taskId, number, way.id, form);
  }

  /**
   * Starts the work items that haven't started yet, each along the manual
   * transition out of its column that leads to a started column. They are
   * started one after another, and their agents then work at once.
   */
  async startWorkItems(
    taskId: string,
    numbers: number[],
  ): Promise<StartResult[]> {
    const items = [];
    for (const number of new Set(numbers)) {
      items.push(await this.item(taskId, number));
    }
    const board = await this.board(taskId);
    const results: StartResult[] = [];
    for (const item of items) {
      results.push(await this.start(item, board));
    }
    return results;
  }

  /**
   * The work item's agent says it is done, with a note of what it did. The
   * checks of the `agent_finished` transition out of its column run now, so
   * the agent hears how they went. If they pass, the work item waits to move
   * along it once the agent's turn ends; the wait is saved, so a restart
   * still moves it. If they fail, a move waiting from before is dropped.
   */
  async finishWorkItem(
    sessionId: string,
    outcome: string,
  ): Promise<FinishResult> {
    const session = await this.sessionService.getSession(sessionId);
    const itemId = session.workItemId;
    if (itemId === null) throw new NotAWorkItemSessionError(sessionId);
    return this.locks.run(itemId, async () => {
      const item = await this.itemById(itemId);
      const note = outcome.trim();
      await this.workItemRepository.updateWorkItem(item.id, {outcome: note});
      await this.sessionService.log(sessionId, 'finished', {outcome: note});
      this.boardEvents.changed(item.taskId);
      const board = await this.workflowService.getBoard(item.taskId);
      const transition = board?.transitions.find(
        t => t.fromColumnId === item.columnId && t.trigger === 'agent_finished',
      );
      if (!board || !transition) return {next: null, failure: null, checks: []};

      const story = (await this.ownSession(item)).id;
      const checks: CheckRun[] = [];
      const failure = await this.runActions(transition.before, item, {
        story,
        column: this.column(board, transition.fromColumnId),
        checks,
      });
      if (failure) {
        if (item.pendingTransitionId !== null) {
          await this.setPending(item, null);
        }
        await this.refused(story, item, board, transition, failure);
        return {next: null, failure, checks};
      }
      // Finishing again in the same turn doesn't move it twice.
      if (item.pendingTransitionId !== transition.id) {
        await this.setPending(item, transition.id);
        void this.sessionService
          .afterTurn(sessionId)
          .then(() => this.movePending(item.id));
      }
      const to = board.columns.find(c => c.id === transition.toColumnId);
      return {next: to?.name ?? null, failure: null, checks};
    });
  }

  /**
   * Moves the work items that were waiting to move when the app last
   * stopped. Their agents' turns are over, and their checks passed.
   */
  async resumePendingMoves(): Promise<void> {
    const items = await this.workItemRepository.listWorkItemsWithPendingMoves();
    for (const item of items) await this.movePending(item.id);
  }

  /**
   * The person comments on a work item: it goes to the session its agent
   * works in now, and stops the turn it is on. Resolves with that session.
   */
  async commentOnWorkItem(
    taskId: string,
    number: number,
    text: string,
  ): Promise<SessionState> {
    const said = text.trim();
    if (said === '') throw new BlankCommentError();
    const item = await this.item(taskId, number);
    const session = await this.currentSession(item.id);
    this.prompt(session.id, said, null, 'interrupt');
    return session;
  }

  /**
   * The session the work item's agent works in now: its column's, or, in a
   * column the person works, the work item's own. Made if it has none yet.
   */
  async currentSession(workItemId: string): Promise<SessionState> {
    const item = await this.itemById(workItemId);
    const columns = await this.workflowService.listBoardColumns(item.taskId);
    const column = columns.find(c => c.id === item.columnId);
    if (column?.kind !== 'agent' || column.session === 'item') {
      return this.ownSession(item);
    }
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    return (
      sessions.filter(s => s.columnId === column.id).at(-1) ??
      this.newSession(item, column.id)
    );
  }

  private async start(
    item: WorkItemRecord,
    {columns, transitions}: Workflow,
  ): Promise<StartResult> {
    const result = (reason: string | null, started = false) => ({
      number: item.number,
      started,
      reason,
    });
    const column = columns.find(c => c.id === item.columnId);
    if (!column) return result('It is in no column.');
    if (column.category !== 'unstarted') {
      return result(`It is in "${column.name}" already.`);
    }
    const ways = transitions.filter(
      t => t.fromColumnId === column.id && t.trigger === 'manual',
    );
    const leadsToStarted = (t: TransitionRecord) =>
      columns.find(c => c.id === t.toColumnId)?.category === 'started';
    const way = ways.find(leadsToStarted) ?? ways[0];
    if (!way) {
      return result(
        `No transition the person can take leads out of "${column.name}".`,
      );
    }
    if (way.formLabel !== null) {
      return result(`"${way.name}" needs "${way.formLabel}" filled in.`);
    }
    const moved = await this.locks.run(item.id, () =>
      this.follow(item.id, way.id, 'person', {}),
    );
    return result(moved.failure?.message ?? null, moved.moved);
  }

  /**
   * Moves the work item along the transition it waits to move along, if it
   * still waits. It waits no more once this is done, whatever happened.
   * Never throws: what goes wrong is logged in its story.
   */
  private async movePending(itemId: string): Promise<void> {
    await this.locks
      .run(itemId, async () => {
        const item = await this.workItemRepository.getWorkItem(itemId);
        const waitsOn = item?.pendingTransitionId ?? null;
        if (item === null || waitsOn === null) return;
        try {
          await this.follow(item.id, waitsOn, 'agent', {checked: true});
        } catch (error) {
          const board = await this.workflowService.getBoard(item.taskId);
          await this.sessionService.log(
            (await this.ownSession(item)).id,
            'move_failed',
            {
              transition:
                board?.transitions.find(t => t.id === waitsOn)?.name ?? null,
              message: error instanceof Error ? error.message : String(error),
            },
          );
        } finally {
          const now = await this.workItemRepository.getWorkItem(itemId);
          if (now !== null && now.pendingTransitionId !== null) {
            await this.setPending(now, null);
          }
        }
      })
      .catch(() => {});
  }

  /**
   * Moves the work item along the transition, as the class says. `checked`
   * skips the transition's checks, which have passed already. A move drops
   * any move the work item was waiting to make.
   */
  private async follow(
    itemId: string,
    transitionId: string,
    by: Mover,
    {form, checked = false}: {form?: string; checked?: boolean},
    autoMoves = 0,
  ): Promise<MoveResult> {
    const item = await this.itemById(itemId);
    const board = await this.board(item.taskId);
    const transition = board.transitions.find(t => t.id === transitionId);
    if (!transition) throw new TransitionNotFoundError(transitionId);
    if (item.columnId !== transition.fromColumnId) {
      throw new NotInColumnError(item.number, transition.name);
    }
    const from = this.column(board, transition.fromColumnId);
    const to = this.column(board, transition.toColumnId);
    const story = (await this.ownSession(item)).id;

    const leaving = [...(checked ? [] : transition.before), ...from.onLeave];
    const refusal = await this.runActions(leaving, item, {
      story,
      column: from,
    });
    if (refusal) {
      await this.refused(story, item, board, transition, refusal);
      return {moved: false, columnId: from.id, failure: refusal};
    }

    await this.workItemRepository.updateWorkItem(item.id, {
      columnId: to.id,
      pendingTransitionId: null,
    });
    const moved: WorkItemRecord = {
      ...item,
      columnId: to.id,
      pendingTransitionId: null,
    };
    this.boardEvents.changed(item.taskId);
    await this.sessionService.log(story, 'moved', {
      transition: transition.name,
      from: from.name,
      to: to.name,
      colors: {from: from.color, to: to.color},
      by,
    });
    // The new column's session, made now so prompts sent on the way in reach
    // it.
    const agent =
      to.kind === 'agent' ? await this.columnSession(moved, to) : null;
    const failure = await this.runActions(
      [...transition.after, ...to.onEnter],
      moved,
      {story, column: to, agent: agent?.id},
    );
    if (failure) {
      await this.sessionService.log(story, 'action_failed', {
        transition: transition.name,
        ...failure,
      });
      // The board shows what failed.
      this.boardEvents.changed(item.taskId);
      return {moved: true, columnId: to.id, failure};
    }
    if (agent) {
      this.prompt(agent.id, promptFor(moved, to, transition, form), {
        column: to.name,
      });
    }

    const auto = board.transitions.find(
      t => t.fromColumnId === to.id && t.trigger === 'auto',
    );
    if (auto && autoMoves < MOST_AUTO_MOVES) {
      const next = await this.follow(
        item.id,
        auto.id,
        'auto',
        {},
        autoMoves + 1,
      );
      if (next.moved) return next;
    }
    return {moved: true, columnId: to.id, failure: null};
  }

  /**
   * Runs the actions in order, and stops at the first that fails. Prompts go
   * to `agent`'s session, or else the one the work item's agent works in
   * now, as coming from `column`: the one the work item is in as they run.
   */
  private async runActions(
    actions: WorkflowAction[],
    item: WorkItemRecord,
    {
      story,
      column,
      agent,
      checks,
    }: {
      story: string;
      column: ColumnRecord;
      agent?: string;
      checks?: CheckRun[];
    },
  ): Promise<ActionFailure | null> {
    for (const action of actions) {
      if (action.type === 'send_prompt') {
        let text: string;
        try {
          text = await this.actionService.fillIn(action.text, item.id);
        } catch (error) {
          return {
            action: action.type,
            message: error instanceof Error ? error.message : String(error),
          };
        }
        this.prompt(agent ?? (await this.currentSession(item.id)).id, text, {
          column: column.name,
        });
        continue;
      }
      const result = await this.actionService.run(action, item.id);
      if (result.check) {
        checks?.push(result.check);
        await this.sessionService.log(story, 'check_ran', result.check);
      }
      if (!result.ok) {
        return {
          action: action.type,
          message: result.message,
          ...(result.check && {check: result.check}),
        };
      }
    }
    return null;
  }

  /**
   * Logs that the move was refused, with its columns and why, and tells the
   * board, which shows it.
   */
  private async refused(
    story: string,
    item: WorkItemRecord,
    board: Workflow,
    transition: TransitionRecord,
    failure: ActionFailure,
  ): Promise<void> {
    const from = this.column(board, transition.fromColumnId);
    const to = this.column(board, transition.toColumnId);
    await this.sessionService.log(story, 'move_refused', {
      transition: transition.name,
      from: from.name,
      to: to.name,
      colors: {from: from.color, to: to.color},
      action: failure.action,
      message: failure.message,
    });
    this.boardEvents.changed(item.taskId);
  }

  /**
   * What went wrong with the work item's last move, from its own session's
   * log: its latest refusal or failed action, unless a move came after it.
   * `null` for a work item with no session of its own, which never moved;
   * none is made for it.
   */
  private async failureOf(
    sessions: readonly SessionState[],
  ): Promise<WorkItemFailure | null> {
    const own = sessions.find(s => s.columnId === null);
    if (!own) return null;
    const last = await this.sessionService.latestEvent(own.id, FAILURE_EVENTS);
    if (last === null || last.type === 'moved') return null;
    const {message} = (last.data ?? {}) as {message?: unknown};
    return {
      message: typeof message === 'string' ? message : '',
      at: last.createdAt,
    };
  }

  private async setPending(
    item: WorkItemRecord,
    transitionId: string | null,
  ): Promise<void> {
    await this.workItemRepository.updateWorkItem(item.id, {
      pendingTransitionId: transitionId,
    });
    this.boardEvents.changed(item.taskId);
  }

  /**
   * The session a column's agent works in, as the column says: the work
   * item's own; the one the column keeps for it, made the first time; or a
   * new one each time it comes in.
   */
  private async columnSession(
    item: WorkItemRecord,
    column: ColumnRecord,
  ): Promise<SessionState> {
    switch (column.session) {
      case 'item':
        return this.ownSession(item);
      case 'column': {
        const sessions = await this.sessionService.listWorkItemSessions(
          item.id,
        );
        const kept = sessions.filter(s => s.columnId === column.id).at(-1);
        return kept ?? this.newSession(item, column.id);
      }
      case 'each_time':
        return this.newSession(item, column.id);
    }
  }

  /** The work item's own session, where its story is logged. Made if it has none. */
  private async ownSession(item: WorkItemRecord): Promise<SessionState> {
    const sessions = await this.sessionService.listWorkItemSessions(item.id);
    return (
      sessions.find(s => s.columnId === null) ?? this.newSession(item, null)
    );
  }

  private async newSession(
    item: WorkItemRecord,
    columnId: string | null,
  ): Promise<SessionState> {
    const task = await this.taskRepository.getTask(item.taskId);
    if (task === null) throw new TaskNotFoundError(item.taskId);
    return this.sessionService.createWorkItemSession(
      task.projectId,
      item.id,
      columnId,
    );
  }

  /** The task a work item's session works on. `null` for a project's chat. */
  private async taskOfSession(sessionId: string): Promise<string | null> {
    const session = await this.sessionService.getSession(sessionId);
    if (session.workItemId === null) return null;
    const item = await this.workItemRepository.getWorkItem(session.workItemId);
    return item?.taskId ?? null;
  }

  /**
   * Sends without waiting: how the turn goes is in the session's log. The
   * board's own prompts come from a column, which the log keeps with them;
   * the person's come from no one but them.
   */
  private prompt(
    sessionId: string,
    text: string,
    source: PromptSource | null,
    whenBusy: 'queue' | 'interrupt' = 'queue',
  ): void {
    this.sessionService
      .send(sessionId, text, {whenBusy, ...(source && {source})})
      .catch(() => {});
  }

  private async board(taskId: string): Promise<Workflow> {
    const board = await this.workflowService.getBoard(taskId);
    if (board === null) throw new NoBoardError(taskId);
    return board;
  }

  private column(board: Workflow, id: string): ColumnRecord {
    const column = board.columns.find(c => c.id === id);
    // A transition's columns are on its board, by its foreign keys.
    if (!column) throw new Error(`The board has no column "${id}".`);
    return column;
  }

  private async item(taskId: string, number: number): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItemByNumber(
      taskId,
      number,
    );
    if (item === null) throw new WorkItemNotFoundError(number);
    return item;
  }

  private async itemById(id: string): Promise<WorkItemRecord> {
    const item = await this.workItemRepository.getWorkItem(id);
    // It was there a moment ago; it was deleted since.
    if (item === null) throw new Error('The work item is gone.');
    return item;
  }
}

/**
 * Where a transition the person takes leads, and what it is called, like
 * `"In progress" (Changes requested, needs "What to fix")`.
 */
function moveText(board: Workflow, transition: TransitionRecord): string {
  const to = board.columns.find(c => c.id === transition.toColumnId);
  const form = transition.formLabel ? `, needs "${transition.formLabel}"` : '';
  return `"${to?.name ?? ''}" (${transition.name}${form})`;
}

/** What a column's agent is told when a work item comes in. */
function promptFor(
  item: WorkItemRecord,
  column: ColumnRecord,
  transition: TransitionRecord,
  form: string | undefined,
): string {
  return [
    `W${item.number} has come into "${column.name}".`,
    column.prompt,
    transition.prompt,
    form ? `${transition.formLabel ?? 'Note'}: ${form}` : '',
  ]
    .filter(part => part.trim() !== '')
    .join('\n\n');
}
