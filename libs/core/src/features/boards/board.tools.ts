import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {ColumnRecord, WorkflowNodeRecord} from '@tukod/infra-db';
import {z} from 'zod';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService, TaskState} from '../tasks/task.service';
import {isNodeType, NODE_TYPES, portsOf} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {BoardService, BoardTask} from './board.service';
import type {MoveOutcome} from './graph-runner';

/** What the board tools work through. */
export interface BoardToolServices {
  taskService: TaskService;
  workflowService: WorkflowService;
  boardService: BoardService;
}

const taskKey = z.string().describe("The task's key, like TUK-12.");

/**
 * The tools the project's chat works its board with, for the person: seeing
 * it and its workflow, moving tasks, and commenting on them. Each can only
 * touch the project's own tasks.
 */
export function boardTools(
  {taskService, workflowService, boardService}: BoardToolServices,
  projectId: string,
): AgentTool[] {
  const ownTask = async (key: string): Promise<TaskState> => {
    const task = await taskService.getTaskByKey(projectId, key);
    if (task === null) throw new TaskNotFoundError(key);
    return task;
  };

  return [
    defineTool({
      name: 'get_board',
      description:
        "The project's board: its columns in order with the tasks in each, what waits on the person, its named agents, and its workflow: every chain from an event, through conditions, to what it does.",
      input: z.object({}),
      run: async () =>
        boardText(
          await workflowService.boardOf(projectId),
          await boardService.listTasks(projectId),
        ),
    }),
    defineTool({
      name: 'move_task',
      description:
        'Moves a task to another column of the board, for the person, as if they dragged it: into In progress starts it, and into a done column approves it, so its folder is deleted once its work is handed over. Only when they say so. It may be refused; then it says why.',
      input: z.object({
        task: taskKey,
        to: z.string().describe("The column's name."),
      }),
      run: async ({task, to}) => {
        const found = await ownTask(task);
        const result = await boardService.moveTask(found.id, to);
        const columns = await workflowService.columnsOf(projectId);
        return movedText(found.key, result, columns);
      },
    }),
    defineTool({
      name: 'approve_anyway',
      description:
        'Approves a task in a done column though its folder still has changes or commits that would be lost with it. Tell the person what would be lost first, and only do it if they say so.',
      input: z.object({task: taskKey}),
      run: async ({task}) => {
        const found = await ownTask(task);
        return (await boardService.approveAnyway(found.id))
          ? `Approved ${found.key}: its folder is deleted, its branches stay.`
          : `${found.key} isn't in a done column, or is approved already.`;
      },
    }),
    defineTool({
      name: 'request_changes',
      description:
        "Asks for changes to what a task's agents did, for the person: if the task has started, its work goes on until they are made. A change to a work item has it done again; one that belongs to none is a new work item.",
      input: z.object({
        task: taskKey,
        text: z.string().describe('What to change.'),
        item: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('The work item it is about. Without it, a new one.'),
      }),
      run: async ({task, text, item}) => {
        const found = await ownTask(task);
        const result = await boardService.requestChanges(
          found.id,
          item === undefined ? {text} : {items: [{number: item, text}]},
        );
        return result.refusal === null
          ? 'Asked for: it is done with the rest of its work.'
          : `Added, but its work can't start: ${result.refusal}`;
      },
    }),
    defineTool({
      name: 'comment_on_task',
      description:
        "Adds the person's comment to a task. The agents it names answer it, like @Reviewer, or else the last one that worked on the task.",
      input: z.object({task: taskKey, text: z.string()}),
      run: async ({task, text}) => {
        const found = await ownTask(task);
        await boardService.commentOnTask(found.id, text);
        return `Added to ${found.key}.`;
      },
    }),
  ];
}

/** Where a move left the task. */
function movedText(
  key: string,
  {moved, columnId, refusal}: MoveOutcome,
  columns: ColumnRecord[],
): string {
  const name = columns.find(c => c.id === columnId)?.name ?? 'no column';
  if (refusal !== null) return `${key} stayed in "${name}": ${refusal}`;
  if (!moved) return `${key} is in "${name}" already.`;
  return `${key} is in "${name}" now.`;
}

const CATEGORIES: Record<ColumnRecord['category'], string> = {
  unstarted: 'not started',
  started: 'started',
  done: 'done',
};

/** A project's board and its workflow as text for an agent. */
export function boardText(board: Workflow | null, tasks: BoardTask[]): string {
  if (board === null) return 'The project has no board.';
  const columns = board.columns.flatMap(column => {
    // An approved task is over: naming them all would only be long.
    const here = tasks.filter(
      t =>
        t.columnId === column.id &&
        t.approvedAt === null &&
        t.cancelledAt === null,
    );
    return [
      `- ${column.name} (${CATEGORIES[column.category]})${here.length > 0 ? '' : ': empty'}`,
      ...here.map(t => {
        const done = t.workItems.filter(i => i.status === 'done').length;
        return `  - ${t.key}: ${t.title} (${done} of ${t.workItems.length} work items done)${t.attention ? ` Waits on the person: ${t.attention.message}` : ''}`;
      }),
    ];
  });
  const agents = board.agents.map(a =>
    [
      `- ${a.name}: ${a.agent}${a.mode ? `, ${a.mode}` : ''}${a.instructions ? '. Its instructions:' : ''}`,
      ...(a.instructions ? a.instructions.split('\n') : []).map(line =>
        `  ${line}`.trimEnd(),
      ),
    ].join('\n'),
  );
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);
  return [
    `# The board, on the workflow ${board.workflow.name}`,
    '',
    '## Columns',
    ...none(columns),
    '',
    '## Named agents',
    ...none(agents),
    '',
    '## Workflow',
    ...none(graphText(board)),
  ].join('\n');
}

/** Every chain of a workflow, from each event, as lines of text. */
export function graphText(board: Workflow): string[] {
  const lines: string[] = [];
  const describe = (node: WorkflowNodeRecord) => nodeText(board, node);
  const walk = (
    node: WorkflowNodeRecord,
    indent: string,
    seen: Set<string>,
  ) => {
    for (const port of portsOf(node, board.columns)) {
      const next = board.wires
        .filter(w => w.fromNodeId === node.id && w.fromPort === port)
        .flatMap(w => board.nodes.filter(n => n.id === w.toNodeId));
      for (const target of next) {
        const way = board.columns.find(c => c.id === port)?.name ?? port;
        const label = port === 'out' ? '→' : `${way} →`;
        if (seen.has(target.id)) {
          lines.push(`${indent}${label} ${describe(target)} (above)`);
          continue;
        }
        lines.push(`${indent}${label} ${describe(target)}`);
        walk(target, `${indent}  `, new Set([...seen, target.id]));
      }
    }
  };
  for (const event of board.nodes.filter(n => n.kind === 'event')) {
    lines.push(`- ${describe(event)}`);
    walk(event, '  ', new Set([event.id]));
  }
  return lines;
}

/** One node as text, with its settings, like `Which column? moving to "Done"`. */
function nodeText(board: Workflow, node: WorkflowNodeRecord): string {
  const label = isNodeType(node.type) ? NODE_TYPES[node.type].label : node.type;
  // A check's name is a question already.
  const named = label.endsWith('?') ? label : `${label}:`;
  const c = node.config;
  const column = (id: unknown) =>
    `"${board.columns.find(col => col.id === id)?.name ?? '?'}"`;
  const agent = (id: unknown) =>
    board.agents.find(a => a.id === id)?.name ?? 'any agent';
  const each = (value: unknown, name: (id: unknown) => string) =>
    Array.isArray(value) && value.length > 0
      ? value.map(name).join(' or ')
      : '?';
  switch (node.type) {
    case 'session_finished':
    case 'session_stuck':
    case 'question_asked':
    case 'clear_session':
      return `${named} ${agent(c.agentId)}`;
    case 'column_is': {
      const which =
        c.which === 'from'
          ? 'moving from'
          : c.which === 'to'
            ? 'moving to'
            : 'in';
      return `${named} ${which} ${each(c.columnIds, column)}`;
    }
    case 'moved_by':
      return `${named} ${String(c.by)}`;
    case 'agent_is':
      return `${named} ${each(c.agentIds, agent)}`;
    case 'task_is':
      return `${named} ${each(c.states, String)}`;
    case 'test_cases_pass':
      return `${named} ${typeof c.atLeast === 'number' ? `at least ${c.atLeast}` : 'all'}`;
    case 'has_tag':
      return `${named} ${each(c.tags, String)}`;
    case 'touches_files':
      return `${named} ${each(c.patterns, String)}`;
    case 'column_has_room':
      return `${named} fewer than ${String(c.max)} in ${column(c.columnId)}`;
    case 'send':
      return `${label} to ${agent(c.agentId)}: "${String(c.text)}"`;
    case 'move': {
      const which =
        c.target === 'next'
          ? `the next task in ${c.fromColumnId ? column(c.fromColumnId) : 'the first not-started column'}`
          : c.target === 'number'
            ? `task ${String(c.number)}`
            : 'it';
      return `${label} ${which} to ${column(c.columnId)}`;
    }
    case 'refuse':
      return `${named} "${String(c.reason)}"`;
    default:
      return label;
  }
}
