import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {ColumnRecord, WorkflowNodeRecord} from '@tukod/infra-db';
import {z} from 'zod';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService} from '../tasks/task.service';
import type {TaskLinkService} from '../tasks/task-link.service';
import type {TaskState} from '../tasks/task-state';
import {isNodeType, NODE_TYPES, portsOf} from '../workflows/node-types';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {BoardService, BoardTask, WouldLose} from './board.service';
import type {MoveOutcome} from './graph-runner';

/** What the board tools work through. */
export interface BoardToolServices {
  taskService: TaskService;
  workflowService: WorkflowService;
  boardService: BoardService;
  taskLinkService: Pick<TaskLinkService, 'linksOf'>;
}

const taskKey = z.string().describe("The task's key, like TUK-12.");

/**
 * The tools the project's chat works its board with, for the person: seeing
 * it and its workflow, moving tasks, and commenting on them. Each can only
 * touch the project's own tasks.
 */
export function boardTools(
  {
    taskService,
    workflowService,
    boardService,
    taskLinkService,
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
        'Moves a task to another column of the board, for the person, as if they dragged it: into In progress starts it. Only when they say so. It may be refused; then it says why.',
      input: z.object({
        task: taskKey,
        to: z.string().describe("The column's name."),
      }),
      run: async ({task, to}) => {
        const found = await ownTask(task);
        const result = await boardService.moveTask(found.id, to);
        const columns = await workflowService.columnsOf(projectId);
        const {needs} = await taskLinkService.linksOf(found.id);
        const first = needs.filter(
          ({status}) => status === 'planning' || status === 'in_progress',
        );
        const starts =
          found.status === 'planning' &&
          columns.find(c => c.id === result.columnId)?.category === 'started';
        return [
          movedText(found.key, result, columns),
          ...(result.moved && starts && first.length > 0
            ? [
                `Tell the person it needs ${first.map(({key}) => key).join(' and ')} done first, and ${first.length === 1 ? "that isn't" : "those aren't"} yet.`,
              ]
            : []),
        ].join(' ');
      },
    }),
    defineTool({
      name: 'archive_task',
      description:
        "Archives a task: ends its agents, deletes its folder and takes it off the board, keeping its history and branches. It can't be undone. Only when the person says so. If its folder has something that is saved nowhere else, or an agent still works, it says what, and does nothing: tell the person, and archive it anyway only if they say so.",
      input: z.object({
        task: taskKey,
        anyway: z
          .boolean()
          .optional()
          .describe('The person was told what would be lost, and said yes.'),
      }),
      run: async ({task, anyway = false}) => {
        const found = await ownTask(task);
        if (found.archivedAt !== null)
          return `${found.key} is archived already.`;
        const lost = anyway
          ? ''
          : lossText(await boardService.wouldLose(found.id));
        if (lost !== '') return `Not archived. ${lost}`;
        await taskService.archiveTask(found.id);
        return `Archived ${found.key}: its folder is gone, its history and branches stay.`;
      },
    }),
    defineTool({
      name: 'request_changes',
      description:
        "Asks for changes to what a task's agents did, for the person: they go straight to the agent that did it, and the task stays in its column. A change to a work item has it done again. Before any agent worked on the task, they are kept until work starts.",
      input: z.object({
        task: taskKey,
        text: z.string().describe('What to change.'),
        item: z
          .number()
          .int()
          .min(1)
          .optional()
          .describe('The work item it is about. Without it, the whole task.'),
      }),
      run: async ({task, text, item}) => {
        const found = await ownTask(task);
        const result = await boardService.requestChanges(
          found.id,
          item === undefined ? {text} : {items: [{number: item, text}]},
        );
        return result.told.length > 0
          ? `Sent to ${result.told.join(' and ')}.`
          : 'Kept: its agents are told once work starts.';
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

/** What archiving a task would lose or cut short, in sentences. `''` for nothing. */
function lossText({
  uncommitted,
  commitsOnNoBranch,
  working,
}: WouldLose): string {
  const commits = commitsOnNoBranch.map(id => id.slice(0, 7)).join(', ');
  return [
    ...(working.length > 0 ? [`Still working: ${working.join(', ')}.`] : []),
    ...(uncommitted.length > 0
      ? [`Not committed: ${uncommitted.join(', ')}.`]
      : []),
    ...(commits === '' ? [] : [`On no branch: ${commits}.`]),
  ].join(' ');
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
    // An archived task is off the board.
    const here = tasks.filter(
      t =>
        t.columnId === column.id &&
        t.archivedAt === null &&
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
    case 'has_label':
      return `${named} ${each(c.labels, String)}`;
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
