import type {
  AutoCompact,
  ColumnCategory,
  ColumnChanges,
  ColumnColor,
  ColumnRecord,
  ColumnRepository,
  NodePort,
  ProjectRepository,
  TaskRepository,
  WireRecord,
  WireRepository,
  WorkflowAgentChanges,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
  WorkflowNodeRecord,
  WorkflowNodeRepository,
  WorkflowRecord,
  WorkflowRepository,
} from '@tukod/infra-db';
import {READY_MADE_WORKFLOWS} from './default-workflow';
import {
  eventsBefore,
  labelOf,
  misfitOf,
  refusalOf,
  type Wiring,
  wiringOf,
} from './wiring';
import {
  isNodeType,
  NEW_AGENT_INSTRUCTIONS,
  NODE_TYPES,
  portsOf,
  TASK_STATES,
  type NodeType,
} from './node-types';
import {
  AgentNotFoundError,
  BadWireError,
  BlankAgentNameError,
  BlankColumnNameError,
  BlankWorkflowNameError,
  ColumnInUseError,
  ColumnNotFoundError,
  LastWorkflowError,
  NodeNotFoundError,
  OnlyColumnError,
  UnknownNodeTypeError,
  WireNotFoundError,
  WorkflowInUseError,
  WorkflowNotFoundError,
} from './workflow.errors';

export interface WorkflowServiceDeps {
  workflowRepository: WorkflowRepository;
  columnRepository: ColumnRepository;
  workflowAgentRepository: WorkflowAgentRepository;
  workflowNodeRepository: WorkflowNodeRepository;
  wireRepository: WireRepository;
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
}

/** A workflow, with how many projects run on it. */
export interface SavedWorkflow extends WorkflowRecord {
  usedBy: number;
}

/** A workflow whole: its columns left to right, its named agents, and its graph. */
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

/** A new named agent. What isn't given is Claude Code in auto, told everything. */
export interface AgentInput {
  name: string;
  agent?: string;
  mode?: string | null;
  model?: string | null;
  effort?: string | null;
  instructions?: string;
  /**
   * When its coding agent compacts on its own: never, as tuned, or at a
   * token count; `null` leaves its default.
   */
  autoCompact?: AutoCompact | null;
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
 * Workflows, which projects run on: a project's board is its workflow's
 * columns, and all of its tasks go by the workflow as it is now. A workflow
 * is its columns, its named agents, and a graph of nodes (events, conditions
 * and actions) wired together, which says what happens to each task.
 */
export class WorkflowService {
  private readonly workflowRepository: WorkflowRepository;
  private readonly columnRepository: ColumnRepository;
  private readonly agentRepository: WorkflowAgentRepository;
  private readonly nodeRepository: WorkflowNodeRepository;
  private readonly wireRepository: WireRepository;
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;

  constructor({
    workflowRepository,
    columnRepository,
    workflowAgentRepository,
    workflowNodeRepository,
    wireRepository,
    projectRepository,
    taskRepository,
  }: WorkflowServiceDeps) {
    this.workflowRepository = workflowRepository;
    this.columnRepository = columnRepository;
    this.agentRepository = workflowAgentRepository;
    this.nodeRepository = workflowNodeRepository;
    this.wireRepository = wireRepository;
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
  }

  /** The workflows, oldest first, each with how many projects run on it. */
  async listWorkflows(): Promise<SavedWorkflow[]> {
    const saved = await this.workflowRepository.listWorkflows();
    return Promise.all(
      saved.map(async workflow => ({
        ...workflow,
        usedBy: await this.workflowRepository.countProjectsOn(workflow.id),
      })),
    );
  }

  /** A new workflow, a copy of this one, named as given or "<its name> copy". */
  async duplicateWorkflow(id: string, name?: string): Promise<WorkflowRecord> {
    const source = await this.workflowRepository.getWorkflow(id);
    if (source === null) throw new WorkflowNotFoundError(id);
    return this.workflowRepository.copyWorkflow(id, {
      name: name === undefined ? `${source.name} copy` : workflowName(name),
    });
  }

  /** A workflow, whole. */
  async getWorkflow(id: string): Promise<Workflow> {
    const workflow = await this.workflowRepository.getWorkflow(id);
    if (workflow === null) throw new WorkflowNotFoundError(id);
    return this.whole(workflow);
  }

  /** The workflow the project runs on, whole. `null` if it has none. */
  async boardOf(projectId: string): Promise<Workflow | null> {
    const id = await this.workflowIdOf(projectId);
    const workflow =
      id === null ? null : await this.workflowRepository.getWorkflow(id);
    return workflow === null ? null : this.whole(workflow);
  }

  /** The project's board's columns, left to right. None if it has no workflow. */
  async columnsOf(projectId: string): Promise<ColumnRecord[]> {
    const id = await this.workflowIdOf(projectId);
    return id === null ? [] : this.columnRepository.listColumnsByWorkflow(id);
  }

  /** A new workflow: To do and Done, and nothing that happens yet. */
  async createWorkflow(name: string): Promise<WorkflowRecord> {
    const workflow = await this.workflowRepository.createWorkflow({
      name: workflowName(name),
    });
    for (const column of [
      {name: 'To do', category: 'unstarted', color: 'gray'},
      {name: 'Done', category: 'done', color: 'green'},
    ] as const) {
      await this.columnRepository.createColumn({
        ...column,
        workflowId: workflow.id,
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
   * Deletes a workflow, whole. One a project runs on stays, and so does the
   * last one.
   */
  async removeWorkflow(id: string): Promise<void> {
    await this.exists(id);
    if ((await this.workflowRepository.listWorkflows()).length === 1) {
      throw new LastWorkflowError(id);
    }
    const usedBy = await this.workflowRepository.countProjectsOn(id);
    if (usedBy > 0) throw new WorkflowInUseError(id, usedBy);
    await this.workflowRepository.deleteWorkflow(id);
  }

  /** The workflow a new project runs on: the first one. `null` if there is none. */
  async workflowForNewProject(): Promise<WorkflowRecord | null> {
    const [first] = await this.workflowRepository.listWorkflows();
    return first ?? null;
  }

  /** Saves the ready-made workflows, if there is no workflow yet. */
  async seedWorkflows(): Promise<void> {
    await this.workflowRepository.seedWorkflows(READY_MADE_WORKFLOWS);
  }

  /**
   * Adds a column at the right end: a started gray one unless told. One for
   * new tasks, or a done one, takes that over from the column that was it.
   */
  async addColumn(
    workflowId: string,
    input: ColumnInput,
  ): Promise<ColumnRecord> {
    const name = textName(input.name, () => new BlankColumnNameError());
    await this.exists(workflowId);
    if (input.category !== undefined) {
      await this.takeOver(workflowId, input.category);
    }
    return this.columnRepository.createColumn({
      category: input.category ?? 'started',
      color: input.color ?? 'gray',
      workflowId,
      name,
    });
  }

  /**
   * Changes what is given. A name can't be made blank. There is always one
   * column for new tasks and one done one: making a column either takes it
   * over from the one that was, and that one can't just stop being it.
   */
  async updateColumn(columnId: string, edit: ColumnEdit): Promise<void> {
    const column = await this.columnRepository.getColumn(columnId);
    if (column === null) throw new ColumnNotFoundError(columnId);
    const changes: ColumnChanges = {
      ...(edit.category !== undefined && {category: edit.category}),
      ...(edit.color !== undefined && {color: edit.color}),
      ...(edit.name !== undefined && {
        name: textName(edit.name, () => new BlankColumnNameError()),
      }),
    };
    if (edit.category !== undefined && edit.category !== column.category) {
      if (column.category !== 'started') {
        throw new OnlyColumnError(column.category);
      }
      await this.takeOver(column.workflowId, edit.category);
    }
    await this.columnRepository.updateColumn(columnId, changes);
  }

  /** Puts a column at this place, 1 being the left end, the others closing up. */
  async moveColumn(columnId: string, to: number): Promise<void> {
    if (!(await this.columnRepository.moveColumn(columnId, to))) {
      throw new ColumnNotFoundError(columnId);
    }
  }

  /**
   * Deletes a column, with the wires out of the switches that went by it. One
   * with tasks in it stays, and so do the one for new tasks and the done one.
   */
  async removeColumn(columnId: string): Promise<void> {
    const column = await this.columnRepository.getColumn(columnId);
    if (column === null) throw new ColumnNotFoundError(columnId);
    if (column.category !== 'started') {
      throw new OnlyColumnError(column.category);
    }
    const tasks = await this.taskRepository.listTasksByColumn(columnId);
    if (tasks.length > 0) throw new ColumnInUseError(columnId);
    for (const wire of await this.wireRepository.listWiresByWorkflow(
      column.workflowId,
    )) {
      if (wire.fromPort === columnId) {
        await this.wireRepository.deleteWire(wire.id);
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
    await this.exists(workflowId);
    return this.agentRepository.createAgent({
      workflowId,
      name,
      agent: input.agent ?? 'claude-code',
      mode: blankToNull(input.mode, 'auto'),
      model: blankToNull(input.model, null),
      effort: blankToNull(input.effort, null),
      instructions: input.instructions?.trim() ?? NEW_AGENT_INSTRUCTIONS,
      autoCompact: input.autoCompact ?? null,
    });
  }

  /** Changes what is given. A name can't be made blank; a blank mode is none. */
  async updateAgent(agentId: string, edit: AgentEdit): Promise<void> {
    const agent = await this.agentRepository.getAgent(agentId);
    if (agent === null) throw new AgentNotFoundError(agentId);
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
      ...(edit.instructions !== undefined && {
        instructions: edit.instructions.trim(),
      }),
      ...(edit.autoCompact !== undefined && {autoCompact: edit.autoCompact}),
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
   * and then what's given. An action for an agent starts with the first one,
   * and Which column? with every column ticked.
   */
  async addNode(
    workflowId: string,
    input: NodeInput,
  ): Promise<WorkflowNodeRecord> {
    if (!isNodeType(input.type)) throw new UnknownNodeTypeError(input.type);
    const info = NODE_TYPES[input.type];
    await this.exists(workflowId);
    const [first] =
      info.kind === 'action' && Object.hasOwn(info.defaults, 'agentId')
        ? await this.agentRepository.listAgentsByWorkflow(workflowId)
        : [];
    return this.nodeRepository.createNode({
      workflowId,
      kind: info.kind,
      type: info.type,
      config: {
        ...info.defaults,
        ...(first && {agentId: first.id}),
        ...(info.type === 'column_is' && {
          columnIds: (
            await this.columnRepository.listColumnsByWorkflow(workflowId)
          ).map(c => c.id),
        }),
        ...input.config,
      },
      x: input.x,
      y: input.y,
    });
  }

  /**
   * Moves a node, or changes its settings. A choice no longer ticked in a
   * switch takes the wires out of it along. A setting the event that starts
   * its chain can't have, like Moved to after On agent finished, is refused.
   */
  async updateNode(nodeId: string, edit: NodeEdit): Promise<void> {
    const node = await this.nodeRepository.getNode(nodeId);
    if (node === null) throw new NodeNotFoundError(nodeId);
    if (edit.config !== undefined) {
      const set = {...node, config: {...node.config, ...edit.config}};
      const graph = await this.getWorkflow(node.workflowId);
      for (const {type} of eventsBefore(graph, nodeId)) {
        const misfit = misfitOf(set, type);
        // One wrong already can still be changed.
        if (misfit && !misfitOf(node, type)) {
          throw new BadWireError(misfit.message);
        }
      }
    }
    await this.nodeRepository.updateNode(nodeId, {
      ...(edit.x !== undefined && {x: edit.x}),
      ...(edit.y !== undefined && {y: edit.y}),
      ...(edit.config !== undefined && {
        config: {...node.config, ...edit.config},
      }),
    });
    if (edit.config === undefined) return;
    const columns = await this.columnRepository.listColumnsByWorkflow(
      node.workflowId,
    );
    const ports = portsOf(
      {type: node.type, config: {...node.config, ...edit.config}},
      columns,
    );
    for (const wire of await this.wireRepository.listWiresByWorkflow(
      node.workflowId,
    )) {
      if (wire.fromNodeId === nodeId && !ports.includes(wire.fromPort)) {
        await this.wireRepository.deleteWire(wire.id);
      }
    }
  }

  /** Removes a node with its wires. */
  async removeNode(nodeId: string): Promise<void> {
    if (!(await this.nodeRepository.deleteNode(nodeId))) {
      throw new NodeNotFoundError(nodeId);
    }
  }

  /**
   * Wires a node's way out to another node of the same workflow. One that
   * can't work is refused, and a node's ways out are the ones it has as it
   * is set.
   */
  async addWire(workflowId: string, input: WireInput): Promise<WireRecord> {
    const whole = await this.getWorkflow(workflowId);
    const {nodes, wires, columns} = whole;
    const from = nodes.find(n => n.id === input.fromNodeId);
    if (!from) throw new NodeNotFoundError(input.fromNodeId);
    const to = nodes.find(n => n.id === input.toNodeId);
    if (!to) throw new NodeNotFoundError(input.toNodeId);
    if (!portsOf(from, columns).includes(input.fromPort)) {
      throw new BadWireError(
        `${labelOf(from)} has no way out called "${input.fromPort}".`,
      );
    }
    const refused = refusalOf(whole, input);
    if (refused !== null) throw new BadWireError(refused);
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

  /** Which of its nodes can't be wired and why, for the editor to say first. */
  async wiring(workflowId: string): Promise<Wiring> {
    return wiringOf(await this.getWorkflow(workflowId));
  }

  private async workflowIdOf(projectId: string): Promise<string | null> {
    const project = await this.projectRepository.getProject(projectId);
    return project?.workflowId ?? null;
  }

  /** Before a column becomes the one of its kind, the one that was is a started one. */
  private async takeOver(
    workflowId: string,
    category: ColumnCategory,
  ): Promise<void> {
    if (category === 'started') return;
    const columns =
      await this.columnRepository.listColumnsByWorkflow(workflowId);
    for (const column of columns.filter(c => c.category === category)) {
      await this.columnRepository.updateColumn(column.id, {
        category: 'started',
      });
    }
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
export function problemsOf(whole: Workflow): WorkflowProblem[] {
  const {columns, agents, nodes, wires} = whole;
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

  const reachable = new Set(
    nodes
      .filter(n => n.kind === 'event' && n.type !== 'before_task_moved')
      .flatMap(n => [...reachedFrom(n)]),
  );
  const works = [...reachable].some(id => byId.get(id)?.type === 'send');
  if (!works) {
    add({
      level: 'error',
      message: 'No agent is ever told anything, so nothing happens to tasks.',
      fix: 'Wire an event, like On task moved, through to a Send.',
    });
  }

  /** It leads to a Send or a Move with no Which status? before it. */
  const goesOnPaused = (start: WorkflowNodeRecord): boolean => {
    const seen = new Set<string>();
    const queue = [...(next.get(start.id) ?? [])];
    while (queue.length > 0) {
      const id = queue.shift() as string;
      const type = byId.get(id)?.type;
      if (seen.has(id) || type === 'task_is') continue;
      if (type === 'send' || type === 'move') return true;
      seen.add(id);
      queue.push(...(next.get(id) ?? []));
    }
    return false;
  };
  const isTaskState = (value: string) =>
    TASK_STATES.some(state => state === value);

  for (const node of nodes) {
    const config = node.config;
    const label = labelOf(node);
    const missingColumn = (key = 'columnId') =>
      typeof config[key] !== 'string' || !columnIds.has(config[key] as string);
    const missingAgent = () =>
      typeof config.agentId !== 'string' ||
      !agentIds.has(config.agentId as string);
    /** None of a setting's several is there. */
    const none = (key: string, there: (value: string) => boolean) => {
      const value = config[key];
      return !(
        Array.isArray(value) &&
        value.some(v => typeof v === 'string' && there(v))
      );
    };
    const something = (value: string) => value.trim() !== '';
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
      (type === 'column_is' && none('columnIds', id => columnIds.has(id))) ||
      (type === 'column_has_room' && missingColumn())
    ) {
      add({
        level: 'error',
        message: `${label} has no column.`,
        fix: 'Pick its column.',
        nodeId: node.id,
      });
    }
    if (type === 'task_is' && none('states', isTaskState)) {
      add({
        level: 'error',
        message: `${label} has no status.`,
        fix: 'Tick a status.',
        nodeId: node.id,
      });
    }
    if (type === 'session_finished' && goesOnPaused(node)) {
      add({
        level: 'warning',
        message: `${label} goes on even when the agent is paused or waits on you.`,
        fix: 'Put Which status? after it, and go on from Idle.',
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
          message: 'Move has no task number.',
          fix: 'Give the number of the task it moves.',
          nodeId: node.id,
        });
      }
    }
    if (
      (type === 'agent_is' && none('agentIds', id => agentIds.has(id))) ||
      ((type === 'clear_session' || type === 'send') && missingAgent())
    ) {
      add({
        level: 'error',
        message: `${label} has no agent.`,
        fix: 'Pick one of the agents.',
        nodeId: node.id,
      });
    }
    if (type === 'send' && blank('text')) {
      add({
        level: 'error',
        message: `${label} has nothing to say to its agent.`,
        fix: 'Write the message.',
        nodeId: node.id,
      });
    }
    if (type === 'refuse' && blank('reason')) {
      add({
        level: 'warning',
        message: `${label} gives no reason.`,
        fix: 'Say why, so the person knows.',
        nodeId: node.id,
      });
    }
    if (type === 'has_label' && none('labels', something)) {
      add({
        level: 'error',
        message: `${label} has no label.`,
        fix: 'Name the label.',
        nodeId: node.id,
      });
    }
    if (type === 'touches_files' && none('patterns', something)) {
      add({
        level: 'error',
        message: `${label} has no files.`,
        fix: 'Give a path like src/db/**.',
        nodeId: node.id,
      });
    }
    const events = eventsBefore(whole, node.id).map(n => n.type);
    // A Block has one place it works, so it is wrong with no event before it too.
    if (type === 'refuse' && events.length === 0) events.push('');
    for (const event of events) {
      const misfit = misfitOf(node, event);
      if (!misfit) continue;
      add({level: 'error', ...misfit, nodeId: node.id});
      break;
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
