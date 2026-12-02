import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  WorkflowNodeRecord,
  WorkItemRecord,
} from '@tukod/infra-db';
import {z} from 'zod';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService, TaskState} from '../tasks/task.service';
import type {WorkItemService} from '../tasks/work-item.service';
import {isNodeType, NODE_TYPES} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {BoardService} from './board.service';
import type {MoveOutcome} from './graph-runner';

/** What the board tools work through. */
export interface BoardToolServices {
  taskService: TaskService;
  workItemService: WorkItemService;
  workflowService: WorkflowService;
  boardService: BoardService;
}

const taskKey = z.string().describe("The task's key, like TUK-12.");
const item = z.number().int().min(1).describe('The work item, by number.');

/**
 * The tools the project's chat works a task's board with, for the person:
 * seeing it and its workflow, moving work items, and commenting on them.
 * Each can only touch the project's own tasks.
 */
export function boardTools(
  {
    taskService,
    workItemService,
    workflowService,
    boardService,
  }: BoardToolServices,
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
        "A task's board: its columns in order with the work items in each, its named agents, and its workflow: every chain from an event, through conditions, to what it does.",
      input: z.object({task: taskKey}),
      run: async ({task}) => {
        const found = await ownTask(task);
        return boardText(
          found,
          await workflowService.getBoard(found.id),
          await workItemService.listWorkItems(found.id),
        );
      },
    }),
    defineTool({
      name: 'move_work_item',
      description:
        "Moves a work item to another column of its task's board, for the person, as if they dragged it. The workflow may refuse; then it says why.",
      input: z.object({
        task: taskKey,
        item,
        to: z.string().describe("The column's name."),
      }),
      run: async ({task, item: number, to}) => {
        const found = await ownTask(task);
        const result = await boardService.moveWorkItem(found.id, number, to);
        const columns = await workflowService.listBoardColumns(found.id);
        return movedText(number, result, columns);
      },
    }),
    defineTool({
      name: 'comment_on_work_item',
      description:
        "Adds the person's comment to a work item. The workflow decides who hears it: in the default, the agent building it.",
      input: z.object({task: taskKey, item, text: z.string()}),
      run: async ({task, item: number, text}) => {
        const found = await ownTask(task);
        await boardService.commentOnWorkItem(found.id, number, text);
        return `Added to W${number}.`;
      },
    }),
  ];
}

/** Where a move left the work item. */
function movedText(
  number: number,
  {moved, columnId, refusal}: MoveOutcome,
  columns: ColumnRecord[],
): string {
  const name = columns.find(c => c.id === columnId)?.name ?? 'no column';
  if (refusal !== null) return `W${number} stayed in "${name}": ${refusal}`;
  if (!moved) return `W${number} is in "${name}" already.`;
  return `W${number} is in "${name}" now.`;
}

const CATEGORIES: Record<ColumnRecord['category'], string> = {
  unstarted: 'not started',
  started: 'started',
  done: 'done',
};

/** A task's board and its workflow as text for an agent. */
export function boardText(
  task: TaskState,
  board: Workflow | null,
  items: WorkItemRecord[],
): string {
  if (board === null) return `${task.key} has no board.`;
  const columns = board.columns.map(column => {
    const here = items
      .filter(i => i.columnId === column.id)
      .map(i => `W${i.number}`);
    return `- ${column.name} (${CATEGORIES[column.category]}): ${here.length > 0 ? here.join(', ') : 'empty'}`;
  });
  const agents = board.agents.map(
    a =>
      `- ${a.name}: ${a.agent}${a.mode ? `, ${a.mode}` : ''}, one ${a.scope === 'item' ? 'per work item' : 'for the whole task'}${a.instructions ? `. ${a.instructions}` : ''}`,
  );
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);
  return [
    `# Board of ${task.key}: ${board.workflow.name}`,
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
    for (const port of ['out', 'true', 'false'] as const) {
      const next = board.wires
        .filter(w => w.fromNodeId === node.id && w.fromPort === port)
        .flatMap(w => board.nodes.filter(n => n.id === w.toNodeId));
      for (const target of next) {
        const label = port === 'out' ? '→' : `${port} →`;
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

/** One node as text, with its settings, like `Column is: moving to "Done"`. */
function nodeText(board: Workflow, node: WorkflowNodeRecord): string {
  const label = isNodeType(node.type) ? NODE_TYPES[node.type].label : node.type;
  const c = node.config;
  const column = (id: unknown) =>
    `"${board.columns.find(col => col.id === id)?.name ?? '?'}"`;
  const agent = (id: unknown) =>
    board.agents.find(a => a.id === id)?.name ?? 'any agent';
  switch (node.type) {
    case 'start':
      return `${label}: work items in ${c.columnId ? column(c.columnId) : 'the first not-started column'}`;
    case 'session_finished':
    case 'session_stuck':
    case 'question_asked':
      return `${label}: ${agent(c.agentId)}`;
    case 'column_is': {
      const which =
        c.which === 'from'
          ? 'moving from'
          : c.which === 'to'
            ? 'moving to'
            : 'in';
      return `${label}: ${which} ${column(c.columnId)}`;
    }
    case 'moved_by':
      return `${label}: ${String(c.by)}`;
    case 'agent_is':
      return `${label}: ${agent(c.agentId)}`;
    case 'item_is':
      return `${label}: ${String(c.state)}`;
    case 'test_cases_pass':
      return `${label}: ${typeof c.atLeast === 'number' ? `at least ${c.atLeast}` : 'all'}`;
    case 'has_tag':
      return `${label}: ${String(c.tag)}`;
    case 'touches_files':
      return `${label}: ${String(c.pattern)}`;
    case 'column_has_room':
      return `${label}: fewer than ${String(c.max)} in ${column(c.columnId)}`;
    case 'send':
      return `${label} to ${agent(c.agentId)}: "${String(c.text)}"`;
    case 'move': {
      const which =
        c.target === 'next'
          ? `the next work item in ${c.fromColumnId ? column(c.fromColumnId) : 'the first not-started column'}`
          : c.target === 'number'
            ? `W${String(c.number)}`
            : 'it';
      return `${label} ${which} to ${column(c.columnId)}`;
    }
    case 'refuse':
      return `${label}: "${String(c.reason)}"`;
    default:
      return label;
  }
}
