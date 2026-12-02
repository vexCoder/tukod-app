import type {
  AgentScope,
  ColumnCategory,
  ColumnChanges,
  ColumnColor,
  ColumnRecord,
  ColumnRepository,
  NodePort,
  WireRecord,
  WireRepository,
  WorkflowAgentChanges,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
  WorkflowNodeRecord,
  WorkflowNodeRepository,
  WorkflowRecord,
  WorkflowRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import {DEFAULT_WORKFLOW} from './default-workflow';
import {isNodeType, NODE_TYPES, type NodeType} from './node-types';
import {
  AgentNotFoundError,
  BadWireError,
  BlankAgentNameError,
  BlankColumnNameError,
  BlankWorkflowNameError,
  ColumnInUseError,
  ColumnNotFoundError,
  FixedNodeError,
  NoBoardError,
  NodeNotFoundError,
  UnknownNodeTypeError,
  WireNotFoundError,
  WorkflowNotFoundError,
} from './workflow.errors';

export interface WorkflowServiceDeps {
  workflowRepository: WorkflowRepository;
  columnRepository: ColumnRepository;
  workflowAgentRepository: WorkflowAgentRepository;
  workflowNodeRepository: WorkflowNodeRepository;
  wireRepository: WireRepository;
  workItemRepository: WorkItemRepository;
}

/** A workflow whole: its columns left to right, its named agents, and its graph. */
/** A saved workflow, with how many tasks' boards were copied from it. */
export interface SavedWorkflow extends WorkflowRecord {
  usedBy: number;
}

export interface Workflow {
  workflow: WorkflowRecord;
  columns: ColumnRecord[];
  agents: WorkflowAgentRecord[];
  nodes: WorkflowNodeRecord[];
  wires: WireRecord[];
}

export interface ColumnInput {
  name: string;
  category?: ColumnCategory;
  color?: ColumnColor;
}

export type ColumnEdit = Partial<ColumnInput>;

/** A new named agent. What isn't given is Claude Code in auto, one per work item. */
export interface AgentInput {
  name: string;
  agent?: string;
  mode?: string | null;
  model?: string | null;
  effort?: string | null;
  scope?: AgentScope;
  instructions?: string;
  forkFromAgentId?: string | null;
}

export type AgentEdit = Partial<AgentInput>;

export interface NodeInput {
  type: string;
  x: number;
  y: number;
  /** Laid over the type's own defaults. */
  config?: Record<string, unknown>;
}

export interface NodeEdit {
  x?: number;
  y?: number;
  /** Laid over what it has now. */
  config?: Record<string, unknown>;
}

export interface WireInput {
  fromNodeId: string;
  fromPort: NodePort;
  toNodeId: string;
}

/** Something wrong with a workflow, and where. */
export interface WorkflowProblem {
  /** An error stops it working; a warning only might. */
  level: 'error' | 'warning';
  message: string;
  /** How to fix it. */
  fix: string;
  nodeId?: string;
}

/** The colours a column can be, by name. */
export const COLUMN_COLORS = [
  'gray',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
] as const satisfies readonly ColumnColor[];

/**
 * Workflows: the saved ones a task can pick, and each task's own board. A
 * task's board is a copy of the workflow it picked, so changing either never
 * changes the other. A workflow is its columns, its named agents, and a
 * graph of nodes (events, conditions and actions) wired together, which
 * says what happens to each work item. Start and End are always in it.
 */
export class WorkflowService {
  private readonly workflowRepository: WorkflowRepository;
  private readonly columnRepository: ColumnRepository;
  private readonly agentRepository: WorkflowAgentRepository;
  private readonly nodeRepository: WorkflowNodeRepository;
  private readonly wireRepository: WireRepository;
  private readonly workItemRepository: WorkItemRepository;

  constructor({
    workflowRepository,
    columnRepository,
    workflowAgentRepository,
    workflowNodeRepository,
    wireRepository,
    workItemRepository,
  }: WorkflowServiceDeps) {
    this.workflowRepository = workflowRepository;
    this.columnRepository = columnRepository;
    this.agentRepository = workflowAgentRepository;
    this.nodeRepository = workflowNodeRepository;
    this.wireRepository = wireRepository;
    this.workItemRepository = workItemRepository;
  }

  /** The saved workflows, oldest first, each with how many tasks use it. Boards aren't among them. */
  async listWorkflows(): Promise<SavedWorkflow[]> {
    const saved = await this.workflowRepository.listWorkflows();
    return Promise.all(
      saved.map(async workflow => ({
        ...workflow,
        usedBy: await this.workflowRepository.countBoardsFrom(workflow.id),
      })),
    );
  }

  /** A new saved workflow, a copy of this one, named as given or "<its name> copy". */
  async duplicateWorkflow(id: string, name?: string): Promise<WorkflowRecord> {
    const source = await this.workflowRepository.getWorkflow(id);
    if (source === null) throw new WorkflowNotFoundError(id);
    return this.workflowRepository.copyWorkflow(id, {
      name: name === undefined ? `${source.name} copy` : workflowName(name),
      taskId: null,
    });
  }

  /** A saved workflow or a board, whole. */
  async getWorkflow(id: string): Promise<Workflow> {
    const workflow = await this.workflowRepository.getWorkflow(id);
    if (workflow === null) throw new WorkflowNotFoundError(id);
    return this.whole(workflow);
  }

  /** The task's board, whole. `null` if it has none. */
  async getBoard(taskId: string): Promise<Workflow | null> {
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    return board === null ? null : this.whole(board);
  }

  /** The task's board's columns, left to right. None if it has no board. */
  async listBoardColumns(taskId: string): Promise<ColumnRecord[]> {
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    if (board === null) return [];
    return this.columnRepository.listColumnsByWorkflow(board.id);
  }

  /** A new saved workflow: nothing but its Start and End. */
  async createWorkflow(name: string): Promise<WorkflowRecord> {
    const workflow = await this.workflowRepository.createWorkflow({
      name: workflowName(name),
      taskId: null,
    });
    for (const [type, y] of [
      ['start', 0],
      ['end', 280],
    ] as const) {
      await this.nodeRepository.createNode({
        workflowId: workflow.id,
        kind: 'event',
        type,
        config: {...NODE_TYPES[type].defaults},
        x: 0,
        y,
      });
    }
    return workflow;
  }

  async renameWorkflow(id: string, name: string): Promise<void> {
    const checked = workflowName(name);
    if (!(await this.workflowRepository.updateWorkflow(id, {name: checked}))) {
      throw new WorkflowNotFoundError(id);
    }
  }

  /**
   * Deletes a saved workflow, whole. Boards made from it keep their copies.
   * A board goes only with its task.
   */
  async removeWorkflow(id: string): Promise<void> {
    await this.saved(id);
    await this.workflowRepository.deleteWorkflow(id);
  }

  /** Saves a copy of the task's board as a new workflow. */
  async saveBoardAsWorkflow(
    taskId: string,
    name: string,
  ): Promise<WorkflowRecord> {
    const checked = workflowName(name);
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    if (board === null) throw new NoBoardError(taskId);
    return this.workflowRepository.copyWorkflow(board.id, {
      name: checked,
      taskId: null,
    });
  }

  /**
   * The saved workflow a new task would get: the one given, or the first one
   * saved. `null` when none is given and none is saved.
   */
  async workflowForNewTask(
    workflowId?: string,
  ): Promise<WorkflowRecord | null> {
    if (workflowId !== undefined) return this.saved(workflowId);
    const [first] = await this.workflowRepository.listWorkflows();
    return first ?? null;
  }

  /** Gives the task its own copy of the saved workflow, as its board. */
  async makeBoard(taskId: string, workflowId: string): Promise<Workflow> {
    const workflow = await this.saved(workflowId);
    const board = await this.workflowRepository.copyWorkflow(workflow.id, {
      name: workflow.name,
      taskId,
    });
    return this.whole(board);
  }

  /** Saves the Default workflow, if no workflow is saved yet. */
  seedDefaultWorkflow(): Promise<WorkflowRecord | null> {
    return this.workflowRepository.seedWorkflow('Default', DEFAULT_WORKFLOW);
  }

  /** Adds a column at the right end: a started gray one unless told. */
  async addColumn(
    workflowId: string,
    input: ColumnInput,
  ): Promise<ColumnRecord> {
    const name = textName(input.name, () => new BlankColumnNameError());
    await this.exists(workflowId);
    return this.columnRepository.createColumn({
      category: input.category ?? 'started',
      color: input.color ?? 'gray',
      workflowId,
      name,
    });
  }

  /** Changes what is given. A name can't be made blank. */
  async updateColumn(columnId: string, edit: ColumnEdit): Promise<void> {
    const changes: ColumnChanges = {
      ...(edit.category !== undefined && {category: edit.category}),
      ...(edit.color !== undefined && {color: edit.color}),
      ...(edit.name !== undefined && {
        name: textName(edit.name, () => new BlankColumnNameError()),
      }),
    };
    if (!(await this.columnRepository.updateColumn(columnId, changes))) {
      throw new ColumnNotFoundError(columnId);
    }
  }

  /** Puts a column at this place, 1 being the left end, the others closing up. */
  async moveColumn(columnId: string, to: number): Promise<void> {
    if (!(await this.columnRepository.moveColumn(columnId, to))) {
      throw new ColumnNotFoundError(columnId);
    }
  }

  /** Deletes a column. One with work items in it stays. */
  async removeColumn(columnId: string): Promise<void> {
    const column = await this.columnRepository.getColumn(columnId);
    if (column === null) throw new ColumnNotFoundError(columnId);
    const workflow = await this.workflowRepository.getWorkflow(
      column.workflowId,
    );
    if (workflow?.taskId) {
      const items = await this.workItemRepository.listWorkItemsByTask(
        workflow.taskId,
      );
      if (items.some(item => item.columnId === columnId)) {
        throw new ColumnInUseError(columnId);
      }
    }
    await this.columnRepository.deleteColumn(columnId);
  }

  /** Adds a named agent at the end of the list. */
  async addAgent(
    workflowId: string,
    input: AgentInput,
  ): Promise<WorkflowAgentRecord> {
    const name = textName(input.name, () => new BlankAgentNameError());
    const {agents} = await this.getWorkflow(workflowId);
    const forkFrom = input.forkFromAgentId ?? null;
    if (forkFrom !== null && !agents.some(a => a.id === forkFrom)) {
      throw new AgentNotFoundError(forkFrom);
    }
    return this.agentRepository.createAgent({
      workflowId,
      name,
      agent: input.agent ?? 'claude-code',
      mode: blankToNull(input.mode, 'auto'),
      model: blankToNull(input.model, null),
      effort: blankToNull(input.effort, null),
      scope: input.scope ?? 'item',
      instructions: input.instructions?.trim() ?? '',
      forkFromAgentId: forkFrom,
    });
  }

  /** Changes what is given. A name can't be made blank; a blank mode is none. */
  async updateAgent(agentId: string, edit: AgentEdit): Promise<void> {
    const agent = await this.agentRepository.getAgent(agentId);
    if (agent === null) throw new AgentNotFoundError(agentId);
    if (edit.forkFromAgentId) {
      const {agents} = await this.getWorkflow(agent.workflowId);
      if (
        edit.forkFromAgentId === agentId ||
        !agents.some(a => a.id === edit.forkFromAgentId)
      ) {
        throw new AgentNotFoundError(edit.forkFromAgentId);
      }
    }
    const changes: WorkflowAgentChanges = {
      ...(edit.name !== undefined && {
        name: textName(edit.name, () => new BlankAgentNameError()),
      }),
      ...(edit.agent !== undefined && {agent: edit.agent}),
      ...(edit.mode !== undefined && {mode: blankToNull(edit.mode, null)}),
      ...(edit.model !== undefined && {model: blankToNull(edit.model, null)}),
      ...(edit.effort !== undefined && {
        effort: blankToNull(edit.effort, null),
      }),
      ...(edit.scope !== undefined && {scope: edit.scope}),
      ...(edit.instructions !== undefined && {
        instructions: edit.instructions.trim(),
      }),
      ...(edit.forkFromAgentId !== undefined && {
        forkFromAgentId: edit.forkFromAgentId,
      }),
    };
    await this.agentRepository.updateAgent(agentId, changes);
  }

  async removeAgent(agentId: string): Promise<void> {
    if (!(await this.agentRepository.deleteAgent(agentId))) {
      throw new AgentNotFoundError(agentId);
    }
  }

  /**
   * Adds a node of a type the workflow can have, set to the type's defaults
   * and then what's given. Start and End can't be added: they are always
   * there.
   */
  async addNode(
    workflowId: string,
    input: NodeInput,
  ): Promise<WorkflowNodeRecord> {
    if (!isNodeType(input.type)) throw new UnknownNodeTypeError(input.type);
    const info = NODE_TYPES[input.type];
    if (info.fixed) throw new FixedNodeError(info.label);
    await this.exists(workflowId);
    return this.nodeRepository.createNode({
      workflowId,
      kind: info.kind,
      type: info.type,
      config: {...info.defaults, ...input.config},
      x: input.x,
      y: input.y,
    });
  }

  /** Moves a node, or changes its settings. */
  async updateNode(nodeId: string, edit: NodeEdit): Promise<void> {
    const node = await this.nodeRepository.getNode(nodeId);
    if (node === null) throw new NodeNotFoundError(nodeId);
    await this.nodeRepository.updateNode(nodeId, {
      ...(edit.x !== undefined && {x: edit.x}),
      ...(edit.y !== undefined && {y: edit.y}),
      ...(edit.config !== undefined && {
        config: {...node.config, ...edit.config},
      }),
    });
  }

  /** Removes a node with its wires. Start and End stay. */
  async removeNode(nodeId: string): Promise<void> {
    const node = await this.nodeRepository.getNode(nodeId);
    if (node === null) throw new NodeNotFoundError(nodeId);
    if (isNodeType(node.type) && NODE_TYPES[node.type].fixed) {
      throw new FixedNodeError(NODE_TYPES[node.type].label);
    }
    await this.nodeRepository.deleteNode(nodeId);
  }

  /**
   * Wires a node's way out to another node of the same workflow. Nothing
   * goes into an event, and a node's ways out are the ones its type has.
   */
  async addWire(workflowId: string, input: WireInput): Promise<WireRecord> {
    const {nodes, wires} = await this.getWorkflow(workflowId);
    const from = nodes.find(n => n.id === input.fromNodeId);
    if (!from) throw new NodeNotFoundError(input.fromNodeId);
    const to = nodes.find(n => n.id === input.toNodeId);
    if (!to) throw new NodeNotFoundError(input.toNodeId);
    if (from.id === to.id) {
      throw new BadWireError("A node can't be wired to itself.");
    }
    if (to.kind === 'event') {
      throw new BadWireError(
        'Nothing is wired into an event: it starts a chain.',
      );
    }
    const ports = isNodeType(from.type) ? NODE_TYPES[from.type].ports : [];
    if (!ports.includes(input.fromPort)) {
      throw new BadWireError(
        `${labelOf(from)} has no way out called "${input.fromPort}".`,
      );
    }
    const same = wires.find(
      w =>
        w.fromNodeId === from.id &&
        w.fromPort === input.fromPort &&
        w.toNodeId === to.id,
    );
    if (same) return same;
    return this.wireRepository.createWire({workflowId, ...input});
  }

  async removeWire(wireId: string): Promise<void> {
    if (!(await this.wireRepository.deleteWire(wireId))) {
      throw new WireNotFoundError(wireId);
    }
  }

  /** What is wrong with the workflow, worst first. None when it works. */
  async problems(workflowId: string): Promise<WorkflowProblem[]> {
    return problemsOf(await this.getWorkflow(workflowId));
  }

  /** The saved workflow with this id. A board isn't one. */
  private async saved(id: string): Promise<WorkflowRecord> {
    const workflow = await this.workflowRepository.getWorkflow(id);
    if (workflow === null || workflow.taskId !== null) {
      throw new WorkflowNotFoundError(id);
    }
    return workflow;
  }

  private async exists(id: string): Promise<void> {
    if ((await this.workflowRepository.getWorkflow(id)) === null) {
      throw new WorkflowNotFoundError(id);
    }
  }

  private async whole(workflow: WorkflowRecord): Promise<Workflow> {
    return {
      workflow,
      columns: await this.columnRepository.listColumnsByWorkflow(workflow.id),
      agents: await this.agentRepository.listAgentsByWorkflow(workflow.id),
      nodes: await this.nodeRepository.listNodesByWorkflow(workflow.id),
      wires: await this.wireRepository.listWiresByWorkflow(workflow.id),
    };
  }
}

/** What is wrong with a workflow, errors before warnings. */
export function problemsOf({
  columns,
  agents,
  nodes,
  wires,
}: Workflow): WorkflowProblem[] {
  const problems: WorkflowProblem[] = [];
  const add = (problem: WorkflowProblem) => problems.push(problem);
  const columnIds = new Set(columns.map(c => c.id));
  const agentIds = new Set(agents.map(a => a.id));
  const next = new Map<string, string[]>();
  for (const wire of wires) {
    next.set(wire.fromNodeId, [
      ...(next.get(wire.fromNodeId) ?? []),
      wire.toNodeId,
    ]);
  }
  const reachedFrom = (start: WorkflowNodeRecord): Set<string> => {
    const seen = new Set<string>();
    const queue = [...(next.get(start.id) ?? [])];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      if (seen.has(id)) continue;
      seen.add(id);
      queue.push(...(next.get(id) ?? []));
    }
    return seen;
  };
  const byId = new Map(nodes.map(n => [n.id, n]));

  if (!columns.some(c => c.category === 'unstarted')) {
    add({
      level: 'error',
      message: 'No column for new work items.',
      fix: 'Mark a column "Not started": new work items land in the first one.',
    });
  }
  if (!columns.some(c => c.category === 'done')) {
    add({
      level: 'error',
      message: 'No done column.',
      fix: 'Mark a column "Done", so work items and the task can finish.',
    });
  }

  const before = nodes.filter(n => n.type === 'before_item_moved');
  const inBefore = new Set(before.flatMap(n => [...reachedFrom(n)]));
  const reachable = new Set(
    nodes
      .filter(n => n.kind === 'event' && n.type !== 'before_item_moved')
      .flatMap(n => [...reachedFrom(n)]),
  );
  const sendReached = [...reachable].some(id => byId.get(id)?.type === 'send');
  if (!sendReached) {
    add({
      level: 'error',
      message:
        'No agent is ever sent anything, so nothing happens to work items.',
      fix: 'Wire an event, like On item moved, through to a Send.',
    });
  }

  for (const node of nodes) {
    const config = node.config;
    const label = labelOf(node);
    const missingColumn = (key = 'columnId') =>
      typeof config[key] !== 'string' || !columnIds.has(config[key] as string);
    const missingAgent = () =>
      typeof config.agentId !== 'string' ||
      !agentIds.has(config.agentId as string);
    const blank = (key: string) =>
      typeof config[key] !== 'string' || (config[key] as string).trim() === '';

    if (!isNodeType(node.type)) {
      add({
        level: 'error',
        message: `There is no node "${node.type}".`,
        fix: 'Remove it.',
        nodeId: node.id,
      });
      continue;
    }
    const type: NodeType = node.type;
    if (
      (type === 'column_is' || type === 'column_has_room') &&
      missingColumn()
    ) {
      add({
        level: 'error',
        message: `${label} has no column.`,
        fix: 'Pick its column.',
        nodeId: node.id,
      });
    }
    if (type === 'move') {
      if (missingColumn()) {
        add({
          level: 'error',
          message: 'Move has no column to move to.',
          fix: 'Pick the column.',
          nodeId: node.id,
        });
      }
      if (config.target === 'number' && typeof config.number !== 'number') {
        add({
          level: 'error',
          message: 'Move has no work item number.',
          fix: 'Give the number of the work item it moves.',
          nodeId: node.id,
        });
      }
    }
    if (
      (type === 'send' || type === 'agent_is' || type === 'clear_session') &&
      missingAgent()
    ) {
      add({
        level: 'error',
        message: `${label} has no agent.`,
        fix: 'Pick one of the named agents.',
        nodeId: node.id,
      });
    }
    if (type === 'send' && blank('text')) {
      add({
        level: 'error',
        message: 'Send has nothing to send.',
        fix: 'Write the message.',
        nodeId: node.id,
      });
    }
    if (type === 'refuse' && blank('reason')) {
      add({
        level: 'warning',
        message: 'Refuse gives no reason.',
        fix: 'Say why, so the person knows.',
        nodeId: node.id,
      });
    }
    if (type === 'has_tag' && blank('tag')) {
      add({
        level: 'error',
        message: 'Has tag has no tag.',
        fix: 'Name the tag.',
        nodeId: node.id,
      });
    }
    if (type === 'touches_files' && blank('pattern')) {
      add({
        level: 'error',
        message: 'Touches files has no files.',
        fix: 'Give a path like src/db/**.',
        nodeId: node.id,
      });
    }
    if (type === 'start' && config.columnId !== null && missingColumn()) {
      add({
        level: 'error',
        message: 'Start watches a column the workflow no longer has.',
        fix: 'Pick its column.',
        nodeId: node.id,
      });
    }
    if (inBefore.has(node.id) && node.kind === 'action' && type !== 'refuse') {
      add({
        level: 'error',
        message: `${label} comes after Before item moved, which can only check and refuse.`,
        fix: 'Move it after On item moved instead.',
        nodeId: node.id,
      });
    }
    if (type === 'refuse' && !inBefore.has(node.id)) {
      add({
        level: 'error',
        message: 'Refuse only works after Before item moved.',
        fix: 'Wire it after Before item moved.',
        nodeId: node.id,
      });
    }
    const wiredInto = wires.some(w => w.toNodeId === node.id);
    if (node.kind !== 'event' && !wiredInto) {
      add({
        level: 'warning',
        message: `${label} isn't wired to anything before it, so it never runs.`,
        fix: 'Wire it after an event, or remove it.',
        nodeId: node.id,
      });
    }
  }
  return problems.sort((a, b) =>
    a.level === b.level ? 0 : a.level === 'error' ? -1 : 1,
  );
}

function labelOf(node: WorkflowNodeRecord): string {
  return isNodeType(node.type) ? NODE_TYPES[node.type].label : node.type;
}

function workflowName(name: string): string {
  return textName(name, () => new BlankWorkflowNameError());
}

function textName(name: string, blank: () => Error): string {
  const trimmed = name.trim();
  if (trimmed === '') throw blank();
  return trimmed;
}

/** A setting as kept: blank is none; left out, the default. */
function blankToNull(
  value: string | null | undefined,
  fallback: string | null,
): string | null {
  if (value === undefined) return fallback;
  if (value === null) return null;
  return value.trim() || null;
}
