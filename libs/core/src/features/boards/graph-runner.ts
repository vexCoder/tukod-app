import type {PromptImage} from '@tukod/infra-agent';
import type {
  ProjectRepository,
  QuestionRepository,
  SessionRecord,
  TagRepository,
  TaskRepository,
  TestCaseRepository,
  WorkflowNodeRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {TurnEnd} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import type {TaskService} from '../tasks/task.service';
import type {WorktreeService} from '../tasks/worktree.service';
import {
  CONTEXT_BLANKS,
  NODE_TYPES,
  isNodeType,
  type EventType,
} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {AgentSessionService} from './agent-session.service';
import type {BoardEvents} from './board-events';
import {fillTemplate, itemValues} from './fill-ins';
import type {Locks} from './locks';

export interface GraphRunnerDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  tagRepository: TagRepository;
  questionRepository: QuestionRepository;
  taskService: TaskService;
  workflowService: WorkflowService;
  sessionService: SessionService;
  agentSessionService: AgentSessionService;
  worktreeService: WorktreeService;
  boardEvents: BoardEvents;
  locks: Locks;
}

/** Who moved a work item: the person, the workflow, or an agent. */
export type Mover = 'person' | 'workflow' | 'agent';

/** What an event says, besides its work item. */
export interface EventInput {
  /** The work item it's about; `null` for one about the whole task. */
  item: WorkItemRecord | null;
  /** The column it came from, for a move. */
  from?: string | null;
  /** The column it goes to, for a move. */
  to?: string;
  /** Who moved it, for a move. */
  by?: Mover;
  /** The named agent it came from, for a session's event. */
  agentId?: string | null;
  /** Blanks a Send after it can fill in, like `reply`. */
  values?: Record<string, string>;
  /** Pictures a Send after it sends with its text, like a comment's. */
  images?: PromptImage[];
}

/** How a move went. */
export interface MoveOutcome {
  moved: boolean;
  /** The column the work item is in now. */
  columnId: string | null;
  /** Why it was refused, if it was. */
  refusal: string | null;
}

/** How many times a Send sends for one work item before the person must step in. */
export const LOOP_LIMIT = 5;

/** How deep moves can set off more moves, one inside another. */
const MOST_NESTED = 20;

/** A run of the graph for one event. */
interface Run {
  board: Workflow;
  taskId: string;
  input: EventInput;
  /** Nodes already run for this event: two wires into one node run it once. */
  done: Set<string>;
  /** Only checking: conditions and Refuse, nothing that changes anything. */
  checking: boolean;
  refusal: string | null;
  depth: number;
  /** The nodes the work item went through, in order: for following it. */
  path: string[];
}

/**
 * Runs a task's workflow: when something happens to a work item, each event
 * node for it starts a chain, and the work item travels along the wires
 * through conditions (true or false) and actions. Agents are only ever told
 * things; the workflow moves work items, and the person can always drag
 * them. A Send that goes round more than five times for a work item without
 * the person stepping in is held back until they say to keep going.
 */
export class GraphRunner {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly tagRepository: TagRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly taskService: TaskService;
  private readonly workflowService: WorkflowService;
  private readonly sessionService: SessionService;
  private readonly agentSessionService: AgentSessionService;
  private readonly worktreeService: WorktreeService;
  private readonly boardEvents: BoardEvents;
  private readonly locks: Locks;
  /** Ended turns still being handled. */
  private readonly handling = new Set<Promise<void>>();

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    testCaseRepository,
    tagRepository,
    questionRepository,
    taskService,
    workflowService,
    sessionService,
    agentSessionService,
    worktreeService,
    boardEvents,
    locks,
  }: GraphRunnerDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.tagRepository = tagRepository;
    this.questionRepository = questionRepository;
    this.taskService = taskService;
    this.workflowService = workflowService;
    this.sessionService = sessionService;
    this.agentSessionService = agentSessionService;
    this.worktreeService = worktreeService;
    this.boardEvents = boardEvents;
    this.locks = locks;
  }

  /**
   * Starts listening to agents' turns: each turn's folder is snapshotted as
   * it starts and ends, and a named agent's turn that ends sets off its
   * events. Resolves a function that stops listening.
   */
  listen(): () => void {
    const stopStart = this.sessionService.onTurnStart(async session => {
      if (session.taskId === null) return;
      // The folder the session works in: its work item's own, or the
      // combined folder for an agent of the whole task.
      await this.worktreeService
        .snapshotFor(session.taskId, session.workItemId, 'start')
        .catch(() => {});
    });
    const stopEnd = this.sessionService.onTurnEnd(
      (session, workItemId, end) => {
        const handling: Promise<void> = this.turnEnded(session, workItemId, end)
          .catch(() => {})
          .finally(() => this.handling.delete(handling));
        this.handling.add(handling);
      },
    );
    return () => {
      stopStart();
      stopEnd();
    };
  }

  /**
   * Resolves once every agent turn that has ended has been handled: its
   * folder snapshotted and the chains it set off run. A Send in them
   * doesn't wait for the agent's turn it starts.
   */
  async settle(): Promise<void> {
    for (;;) {
      await this.sessionService.told();
      if (this.handling.size === 0) return;
      await Promise.all(this.handling);
    }
  }

  /**
   * Runs every chain that starts from an event of this type, for the work
   * item. Chains for one work item run one after another.
   */
  async fire(
    taskId: string,
    type: EventType,
    input: EventInput,
    depth = 0,
  ): Promise<void> {
    const run = () => this.runEvent(taskId, type, input, depth);
    // Only the outermost event takes the work item's turn: one inside it
    // runs at once, as part of it.
    if (depth === 0 && input.item) {
      await this.locks.run(graphLock(input.item.id), run);
    } else {
      await run();
    }
  }

  /**
   * Moves the work item to the column, unless a Before item moved chain
   * refuses. Then every On item moved chain runs. A move into the column it
   * is in does nothing.
   */
  async moveItem(
    item: WorkItemRecord,
    toColumnId: string,
    by: Mover,
    depth = 0,
  ): Promise<MoveOutcome> {
    const move = () => this.move(item.id, toColumnId, by, depth);
    if (depth === 0) return this.locks.run(graphLock(item.id), move);
    return move();
  }

  /**
   * Why moving the work item to the column would be refused, by trying the
   * Before item moved chains without changing anything. `null` if it would
   * not be.
   */
  async checkMove(
    item: WorkItemRecord,
    toColumnId: string,
    by: Mover,
  ): Promise<string | null> {
    const board = await this.workflowService.getBoard(item.taskId);
    if (board === null) return null;
    const run: Run = {
      board,
      taskId: item.taskId,
      input: {item, from: item.columnId, to: toColumnId, by},
      done: new Set(),
      checking: true,
      refusal: null,
      depth: 0,
      path: [],
    };
    for (const node of eventNodes(board, 'before_item_moved')) {
      await this.walk(run, node);
      if (run.refusal !== null) return run.refusal;
    }
    return null;
  }

  /** Why each of the board's columns would refuse the work item, by column. */
  async refusals(
    item: WorkItemRecord,
    by: Mover,
  ): Promise<Record<string, string | null>> {
    const columns = await this.workflowService.listBoardColumns(item.taskId);
    const out: Record<string, string | null> = {};
    for (const column of columns) {
      out[column.id] =
        column.id === item.columnId
          ? null
          : await this.checkMove(item, column.id, by);
    }
    return out;
  }

  /**
   * The person stepped in: the work item's loop counts start again, so its
   * Sends can go round five more times.
   */
  async personActed(itemId: string): Promise<void> {
    const item = await this.workItemRepository.getWorkItem(itemId);
    if (item === null || Object.keys(item.sendCounts).length === 0) return;
    await this.workItemRepository.updateWorkItem(itemId, {sendCounts: {}});
  }

  /**
   * Sends what a stopped loop held back, and lets it go round five more
   * times. Does nothing if nothing is held.
   */
  async keepGoing(itemId: string): Promise<void> {
    await this.locks.run(graphLock(itemId), async () => {
      const item = await this.workItemRepository.getWorkItem(itemId);
      if (item === null || item.heldSend === null) return;
      const held = item.heldSend;
      await this.workItemRepository.updateWorkItem(itemId, {
        heldSend: null,
        sendCounts: {[held.nodeId]: 1},
      });
      this.boardEvents.changed(item.taskId);
      const task = await this.taskService.getTask(item.taskId);
      const board = await this.workflowService.getBoard(item.taskId);
      const agent = board?.agents.find(a => a.id === held.agentId);
      if (task === null || !agent) return;
      await this.agentSessionService.send(
        task,
        agent,
        item,
        held.text,
        {from: 'Workflow', nodeId: held.nodeId},
        held.images ?? [],
      );
    });
  }

  /** Drops what a stopped loop held back: the work item stays where it is. */
  async stopHere(itemId: string): Promise<void> {
    const item = await this.workItemRepository.getWorkItem(itemId);
    if (item === null || item.heldSend === null) return;
    await this.workItemRepository.updateWorkItem(itemId, {
      heldSend: null,
      sendCounts: {},
    });
    this.boardEvents.changed(item.taskId);
  }

  /** A named agent's turn ended: its folder is snapshotted, and its events go off. */
  private async turnEnded(
    session: SessionRecord,
    workItemId: string | null,
    end: TurnEnd,
  ): Promise<void> {
    if (session.taskId === null) return;
    const taskId = session.taskId;
    await this.worktreeService
      .snapshotFor(taskId, session.workItemId, 'end')
      .catch(() => {});
    if (session.agentId === null) return;
    const item =
      workItemId === null
        ? null
        : await this.workItemRepository.getWorkItem(workItemId);
    const board = await this.workflowService.getBoard(taskId);
    const agentName =
      board?.agents.find(a => a.id === session.agentId)?.name ?? 'An agent';
    if (end.stopReason === 'cancelled') return;
    if (end.stopReason === 'end_turn') {
      // Waiting on the person isn't finished.
      const asked = await this.questionRepository.listQuestionsByTask(taskId);
      if (
        asked.some(q => q.sessionId === session.id && q.answeredAt === null)
      ) {
        return;
      }
      const reply = await this.sessionService.latestEvent(session.id, [
        'message',
      ]);
      await this.fire(taskId, 'session_finished', {
        item,
        agentId: session.agentId,
        values: {
          reply: textIn(reply?.data),
          note: item?.outcome ?? '',
          agent: agentName,
        },
      });
      return;
    }
    const reason =
      end.failure?.message ??
      (end.stopReason === 'max_tokens'
        ? 'it ran out of room to answer'
        : end.stopReason === 'refusal'
          ? 'it refused'
          : `its turn ended with "${end.stopReason ?? 'an error'}"`);
    if (item) {
      const story = await this.agentSessionService.storyOf(item);
      await this.sessionService.log(story.id, 'turn_stuck', {
        agent: agentName,
        message: reason,
      });
      this.boardEvents.changed(taskId);
    }
    await this.fire(taskId, 'session_stuck', {
      item,
      agentId: session.agentId,
      values: {reason, agent: agentName},
    });
  }

  private async runEvent(
    taskId: string,
    type: EventType,
    input: EventInput,
    depth: number,
  ): Promise<void> {
    if (depth > MOST_NESTED) return;
    const board = await this.workflowService.getBoard(taskId);
    if (board === null) return;
    // The work item as it is now, not as the event first saw it.
    const item = input.item
      ? await this.workItemRepository.getWorkItem(input.item.id)
      : null;
    if (input.item && item === null) return;
    const run: Run = {
      board,
      taskId,
      input: {...input, item},
      done: new Set(),
      checking: false,
      refusal: null,
      depth,
      path: [],
    };
    for (const node of eventNodes(board, type)) {
      await this.walk(run, node);
    }
    // Kept in its story, so the editor can light up the way it went.
    const went = run.path.filter(
      id => board.nodes.find(n => n.id === id)?.kind !== 'event',
    );
    if (item && went.length > 0) {
      const story = await this.agentSessionService.storyOf(item);
      await this.sessionService.log(story.id, 'workflow_ran', {
        event: type,
        nodes: run.path,
      });
    }
  }

  private async move(
    itemId: string,
    toColumnId: string,
    by: Mover,
    depth: number,
  ): Promise<MoveOutcome> {
    const item = await this.workItemRepository.getWorkItem(itemId);
    if (item === null) return {moved: false, columnId: null, refusal: null};
    if (item.columnId === toColumnId) {
      return {moved: false, columnId: item.columnId, refusal: null};
    }
    const columns = await this.workflowService.listBoardColumns(item.taskId);
    const from = columns.find(c => c.id === item.columnId) ?? null;
    const to = columns.find(c => c.id === toColumnId);
    if (!to) return {moved: false, columnId: item.columnId, refusal: null};
    const story = await this.agentSessionService.storyOf(item);
    const refusal = await this.checkMove(item, to.id, by);
    if (refusal !== null) {
      await this.sessionService.log(story.id, 'move_refused', {
        from: from?.name ?? null,
        to: to.name,
        by,
        message: refusal,
      });
      this.boardEvents.changed(item.taskId);
      return {moved: false, columnId: item.columnId, refusal};
    }
    await this.workItemRepository.updateWorkItem(item.id, {columnId: to.id});
    const moved = {...item, columnId: to.id};
    await this.sessionService.log(story.id, 'moved', {
      from: from?.name ?? null,
      to: to.name,
      colors: {from: from?.color ?? null, to: to.color},
      by,
    });
    this.boardEvents.changed(item.taskId);
    await this.fire(
      item.taskId,
      'item_moved',
      {item: moved, from: from?.id ?? null, to: to.id, by},
      depth + 1,
    );
    return {moved: true, columnId: to.id, refusal: null};
  }

  /**
   * Runs a node and what is wired after it, breadth first. Each node runs at
   * most once for the event.
   */
  private async walk(run: Run, start: WorkflowNodeRecord): Promise<void> {
    const queue: WorkflowNodeRecord[] = [start];
    while (queue.length > 0) {
      const node = queue.shift() as WorkflowNodeRecord;
      if (run.done.has(node.id)) continue;
      run.done.add(node.id);
      const port = await this.runNode(run, node);
      if (port !== null || node.kind === 'action') run.path.push(node.id);
      if (port === null || run.refusal !== null) continue;
      for (const wire of run.board.wires) {
        if (wire.fromNodeId !== node.id || wire.fromPort !== port) continue;
        const next = run.board.nodes.find(n => n.id === wire.toNodeId);
        if (next) queue.push(next);
      }
    }
  }

  /** Runs one node; says which way out to follow, or `null` to stop. */
  private async runNode(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<'out' | 'true' | 'false' | null> {
    if (!isNodeType(node.type)) return null;
    const config = node.config;
    const {item} = run.input;
    switch (node.type) {
      // Events: their settings filter what they hear.
      case 'start': {
        const watched =
          typeof config.columnId === 'string'
            ? config.columnId
            : run.board.columns.find(c => c.category === 'unstarted')?.id;
        return item && item.columnId === watched ? 'out' : null;
      }
      case 'session_finished':
      case 'session_stuck':
      case 'question_asked':
        return typeof config.agentId === 'string' &&
          config.agentId !== run.input.agentId
          ? null
          : 'out';
      case 'item_created':
      case 'before_item_moved':
      case 'item_moved':
      case 'comment_added':
      case 'start_requested':
      case 'end':
        return 'out';

      // Conditions.
      case 'column_is':
      case 'moved_by':
      case 'agent_is':
      case 'item_is':
      case 'test_cases_pass':
      case 'has_tag':
      case 'touches_files':
      case 'column_has_room':
        return (await this.condition(run, node)) ? 'true' : 'false';

      // Actions. A check only ever refuses.
      case 'refuse': {
        if (!run.checking) return null;
        const reason = typeof config.reason === 'string' ? config.reason : '';
        run.refusal = reason.trim() || 'The workflow refused it.';
        return null;
      }
      case 'send':
        if (run.checking) return null;
        await this.send(run, node);
        return 'out';
      case 'move':
        if (run.checking) return null;
        await this.moveAction(run, node);
        return 'out';
      case 'clear_session':
        if (run.checking) return null;
        await this.clearSession(run, node);
        return 'out';
    }
  }

  private async condition(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<boolean> {
    const config = node.config;
    const {item, from, to, by, agentId} = run.input;
    switch (node.type) {
      case 'column_is': {
        const which = config.which;
        const at =
          which === 'from' ? from : which === 'to' ? to : item?.columnId;
        return at !== undefined && at !== null && at === config.columnId;
      }
      case 'moved_by':
        return by !== undefined && by === config.by;
      case 'agent_is':
        return agentId !== undefined && agentId === config.agentId;
      case 'item_is':
        return item !== null && (await this.stateOf(item)) === config.state;
      case 'test_cases_pass': {
        if (item === null) return false;
        const cases = await this.testCaseRepository.listTestCasesByWorkItem(
          item.id,
        );
        const passed = cases.filter(c => c.status === 'passed').length;
        const atLeast =
          typeof config.atLeast === 'number' ? config.atLeast : cases.length;
        return passed >= atLeast;
      }
      case 'has_tag': {
        if (item === null || typeof config.tag !== 'string') return false;
        const wanted = config.tag.trim().toLowerCase();
        for (const tagId of item.tagIds) {
          const tag = await this.tagRepository.getTag(tagId);
          if (tag?.name.toLowerCase() === wanted) return true;
        }
        return false;
      }
      case 'touches_files': {
        if (item === null || typeof config.pattern !== 'string') return false;
        const pattern = globOf(config.pattern);
        const files = await this.worktreeService
          .itemFiles(item.id)
          .catch(() => []);
        return files.some(file => pattern(file));
      }
      case 'column_has_room': {
        if (typeof config.columnId !== 'string') return false;
        const max = typeof config.max === 'number' ? config.max : 0;
        const items = await this.workItemRepository.listWorkItemsByTask(
          run.taskId,
        );
        const there = items.filter(
          i => i.columnId === config.columnId && i.id !== item?.id,
        );
        return there.length < max;
      }
      default:
        return false;
    }
  }

  /** What a work item's agents are doing now. */
  private async stateOf(
    item: WorkItemRecord,
  ): Promise<'working' | 'idle' | 'waiting' | 'stuck'> {
    if (item.heldSend !== null) return 'waiting';
    const sessions = (
      await this.sessionService.listWorkItemSessions(item.id)
    ).filter(s => s.agentId !== null);
    if (sessions.some(s => s.status === 'waiting')) return 'waiting';
    const open = await this.questionRepository.listQuestionsByWorkItem(item.id);
    if (open.some(q => q.answeredAt === null)) return 'waiting';
    if (sessions.some(s => s.status === 'working' || s.queued.length > 0)) {
      return 'working';
    }
    const events = await this.sessionService.listWorkItemEvents(item.id);
    const last = events.findLast(
      e => e.type === 'turn_stuck' || e.type === 'prompt',
    );
    return last?.type === 'turn_stuck' ? 'stuck' : 'idle';
  }

  private async send(run: Run, node: WorkflowNodeRecord): Promise<void> {
    const agent = run.board.agents.find(a => a.id === node.config.agentId);
    const template = node.config.text;
    if (!agent || typeof template !== 'string' || template.trim() === '') {
      return;
    }
    const {item} = run.input;
    if (agent.scope === 'item' && item === null) return;
    const task = await this.taskService.getTask(run.taskId);
    const taskRecord = await this.taskRepository.getTask(run.taskId);
    if (task === null || taskRecord === null) return;
    const project = await this.projectRepository.getProject(task.projectId);
    if (project === null) return;
    const columns = run.board.columns;
    const nameOf = (id: string | null | undefined) =>
      columns.find(c => c.id === id)?.name ?? '';
    // The project, rules, task and item blocks, read now, only if it has them.
    const blocks = CONTEXT_BLANKS.some(name => template.includes(`{${name}}`))
      ? await this.agentSessionService.contextBlocks(task, item)
      : {};
    const text = fillTemplate(template, {
      ...itemValues(project, taskRecord, item),
      ...blocks,
      from: nameOf(run.input.from),
      to: nameOf(run.input.to),
      by: run.input.by ?? '',
      ...run.input.values,
    });
    const images = run.input.images ?? [];
    if (item !== null) {
      const now = await this.workItemRepository.getWorkItem(item.id);
      if (now === null) return;
      const count = now.sendCounts[node.id] ?? 0;
      if (count >= LOOP_LIMIT) {
        await this.workItemRepository.updateWorkItem(item.id, {
          heldSend: {
            nodeId: node.id,
            agentId: agent.id,
            text,
            ...(images.length > 0 && {images}),
            at: new Date().toISOString(),
          },
        });
        const story = await this.agentSessionService.storyOf(now);
        await this.sessionService.log(story.id, 'loop_stopped', {
          agent: agent.name,
          rounds: count,
        });
        this.boardEvents.changed(run.taskId);
        return;
      }
      await this.workItemRepository.updateWorkItem(item.id, {
        sendCounts: {...now.sendCounts, [node.id]: count + 1},
      });
    }
    await this.agentSessionService.send(
      task,
      agent,
      item,
      text,
      {from: 'Workflow', nodeId: node.id},
      images,
    );
    this.boardEvents.changed(run.taskId);
  }

  /** Clears the named agent's session for the work item, or its whole-task one. */
  private async clearSession(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<void> {
    const agent = run.board.agents.find(a => a.id === node.config.agentId);
    if (!agent) return;
    await this.agentSessionService.clearSession(agent, run.input.item);
    this.boardEvents.changed(run.taskId);
  }

  private async moveAction(run: Run, node: WorkflowNodeRecord): Promise<void> {
    const to = node.config.columnId;
    if (typeof to !== 'string') return;
    const targets = await this.targetsOf(run, node);
    for (const target of targets) {
      await this.move(target.id, to, 'workflow', run.depth);
    }
  }

  /** The work items a Move moves: this one, the next waiting in a column, or one by number. */
  private async targetsOf(
    run: Run,
    node: WorkflowNodeRecord,
  ): Promise<WorkItemRecord[]> {
    const {item} = run.input;
    const config = node.config;
    if (config.target === 'number') {
      if (typeof config.number !== 'number') return [];
      const found = await this.workItemRepository.getWorkItemByNumber(
        run.taskId,
        config.number,
      );
      return found ? [found] : [];
    }
    if (config.target === 'next') {
      const from =
        typeof config.fromColumnId === 'string'
          ? config.fromColumnId
          : run.board.columns.find(c => c.category === 'unstarted')?.id;
      const items = await this.workItemRepository.listWorkItemsByTask(
        run.taskId,
      );
      const next = items.find(i => i.columnId === from && i.id !== item?.id);
      return next ? [next] : [];
    }
    return item ? [item] : [];
  }
}

/** A work item's chains run one after another. */
export const graphLock = (itemId: string) => `graph:${itemId}`;

/** The board's event nodes of a type, in the order they were made. */
function eventNodes(board: Workflow, type: EventType): WorkflowNodeRecord[] {
  return board.nodes.filter(n => n.type === type && n.kind === 'event');
}

/** The text an event's data holds, or `''`. */
function textIn(data: unknown): string {
  const text = (data as {text?: unknown} | null | undefined)?.text;
  return typeof text === 'string' ? text : '';
}

/**
 * Whether a path matches a pattern like `src/db/**` or `*.sql`: `**` is any
 * folders, `*` anything but a slash, `?` one character. A pattern without a
 * slash matches a file's name anywhere.
 */
export function globOf(pattern: string): (path: string) => boolean {
  const glob = pattern
    .trim()
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '');
  let source = '';
  for (let at = 0; at < glob.length; at += 1) {
    const char = glob[at] as string;
    if (char === '*' && glob[at + 1] === '*') {
      source += '.*';
      at += 1;
      if (glob[at + 1] === '/') at += 1;
    } else if (char === '*') {
      source += '[^/]*';
    } else if (char === '?') {
      source += '[^/]';
    } else {
      source += char.replace(/[.+^${}()|[\]\\]/g, '\\$&');
    }
  }
  const whole = new RegExp(`^${source}$`);
  const named = !glob.includes('/');
  return path =>
    whole.test(path) || (named && whole.test(path.split('/').at(-1) ?? ''));
}

/** Kept as a name for what nodes of each kind are called, for logs. */
export const nodeLabel = (type: string) =>
  isNodeType(type) ? NODE_TYPES[type].label : type;
