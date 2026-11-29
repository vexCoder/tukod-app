import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  TransitionRecord,
  WorkflowAction,
  WorkItemRecord,
} from '@tukod/infra-db';
import {z} from 'zod';
import {TaskNotFoundError} from '../tasks/task.errors';
import type {TaskService, TaskState} from '../tasks/task.service';
import type {WorkItemService} from '../tasks/work-item.service';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {BoardService, MoveResult} from './board.service';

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
 * The tools a project's session works a task's board with, for the person:
 * seeing it, moving work items along it, and commenting on them. Each can
 * only touch the project's own tasks.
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
        "A task's board: its columns in order, with what each one does and the work items in it, and the transitions between them, with who moves a work item along each and what runs on the way.",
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
        "Moves a work item to another column of its task's board, for the person, along a transition they can take from its column. Some need a form filled in, like what to fix. If none leads there, it says where the work item can go instead.",
      input: z.object({
        task: taskKey,
        item,
        to: z.string().describe("The column's name."),
        form: z
          .string()
          .optional()
          .describe("What the transition's form asks, if it has one."),
      }),
      run: async ({task, item: number, to, form}) => {
        const found = await ownTask(task);
        const result = await boardService.moveWorkItemTo(
          found.id,
          number,
          to,
          form,
        );
        const board = await workflowService.getBoard(found.id);
        return movedText(number, result, board?.columns ?? []);
      },
    }),
    defineTool({
      name: 'comment_on_work_item',
      description:
        "Adds the person's comment to a work item. It goes to the agent working on it now, which stops what it is doing to read it.",
      input: z.object({task: taskKey, item, text: z.string()}),
      run: async ({task, item: number, text}) => {
        const found = await ownTask(task);
        await boardService.commentOnWorkItem(found.id, number, text);
        return `Sent to W${number}'s agent.`;
      },
    }),
  ];
}

/** Where a move left the work item, and what went wrong on the way. */
function movedText(
  number: number,
  {moved, columnId, failure}: MoveResult,
  columns: ColumnRecord[],
): string {
  const name = columns.find(c => c.id === columnId)?.name ?? 'no column';
  if (!moved) {
    return `W${number} stayed in "${name}": ${failure?.message ?? ''}`.trim();
  }
  if (failure) {
    return `W${number} is in "${name}" now, but then ${failure.action} failed: ${failure.message}`;
  }
  return `W${number} is in "${name}" now.`;
}

const TRIGGERS: Record<TransitionRecord['trigger'], string> = {
  manual: 'moved by the person',
  agent_finished: 'moved when the agent finishes',
  auto: 'moved by tukod at once',
};

const CATEGORIES: Record<ColumnRecord['category'], string> = {
  unstarted: 'not started',
  started: 'started',
  done: 'done',
};

/** An action on one line, as an agent reads it. */
export function actionText(action: WorkflowAction): string {
  switch (action.type) {
    case 'create_branch':
      return `make the branch ${action.name} from ${action.from}`;
    case 'create_worktree':
      return `make the branch ${action.name} from ${action.from}, in a worktree of its own`;
    case 'merge':
      return `merge into ${action.into}`;
    case 'remove_worktree':
      return 'remove the worktree';
    case 'remove_branch':
      return `delete the branch ${action.name}`;
    case 'approve':
      return 'approve';
    case 'send_prompt':
      return `tell the agent: ${action.text}`;
    case 'run_check':
      return action.command
        ? `run the check \`${action.command}\``
        : 'run no check';
    case 'no_uncommitted_changes':
      return 'nothing is left uncommitted';
    case 'has_branch':
      return 'it has a branch';
    case 'has_worktree':
      return 'it has a worktree';
    case 'test_cases_passed':
      return 'every test case is marked passed';
    case 'questions_answered':
      return 'every question it depends on is answered';
  }
}

const actionsText = (label: string, actions: WorkflowAction[]) =>
  actions.length > 0
    ? [`  ${label}: ${actions.map(actionText).join('; ')}`]
    : [];

/** A task's board as text for an agent. */
export function boardText(
  task: TaskState,
  board: Workflow | null,
  items: WorkItemRecord[],
): string {
  if (board === null) return `${task.key} has no board.`;
  const name = (id: string) =>
    board.columns.find(c => c.id === id)?.name ?? 'a column it lacks';
  const columns = board.columns.flatMap(column => {
    const who =
      column.kind === 'manual'
        ? 'the person'
        : `${column.freshSession ? 'a fresh agent each time' : 'an agent'} that ${column.canEdit ? 'can change the code' : 'only reads'}`;
    const here = items
      .filter(i => i.columnId === column.id)
      .map(i => `W${i.number}`);
    return [
      `- ${column.name} (worked by ${who}; ${CATEGORIES[column.category]}): ${here.length > 0 ? here.join(', ') : 'empty'}`,
      ...(column.prompt ? [`  Prompt: ${column.prompt}`] : []),
      ...actionsText('When a work item comes in', column.onEnter),
      ...actionsText('When a work item leaves', column.onLeave),
    ];
  });
  const transitions = board.transitions.flatMap(t => [
    `- ${t.name}: "${name(t.fromColumnId)}" to "${name(t.toColumnId)}", ${TRIGGERS[t.trigger]}${t.formLabel ? `, needs "${t.formLabel}"` : ''}`,
    ...(t.prompt ? [`  Prompt: ${t.prompt}`] : []),
    ...actionsText('Checks', t.before),
    ...actionsText('After', t.after),
  ]);
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);
  return [
    `# Board of ${task.key}: ${board.workflow.name}`,
    '',
    '## Columns',
    ...none(columns),
    '',
    '## Transitions',
    ...none(transitions),
  ].join('\n');
}
