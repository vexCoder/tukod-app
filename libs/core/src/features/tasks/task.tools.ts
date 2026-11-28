import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  GoalRecord,
  MilestoneRecord,
  QuestionRecord,
  TagRecord,
  WorkItemRecord,
} from '@tukod/infra-db';
import {z} from 'zod';
import {TagNotFoundError} from '../projects/tag.errors';
import type {TagService} from '../projects/tag.service';
import type {ColumnService} from './column.service';
import type {GoalService} from './goal.service';
import type {MilestoneService} from './milestone.service';
import {answerText, type QuestionService} from './question.service';
import {TaskNotFoundError} from './task.errors';
import type {TaskService, TaskState} from './task.service';
import type {WorkItemService} from './work-item.service';

/** What the task tools work through. */
export interface TaskToolServices {
  taskService: TaskService;
  questionService: QuestionService;
  milestoneService: MilestoneService;
  goalService: GoalService;
  workItemService: WorkItemService;
  columnService: ColumnService;
  tagService: TagService;
}

const taskKey = z.string().describe("The task's key, like TUK-12.");
const number = z.number().int().min(1);

/**
 * The tools a project's session plans tasks with. Tasks are named by their
 * key, like TUK-12. Each tool can only touch the project's own tasks; another
 * project's task is refused as not found.
 */
export function taskTools(
  services: TaskToolServices,
  projectId: string,
): AgentTool[] {
  const {
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
  } = services;

  /** The task with this key, if it is this project's. */
  const ownTask = async (key: string): Promise<TaskState> => {
    const task = await taskService.getTaskByKey(projectId, key);
    if (task === null) throw new TaskNotFoundError(key);
    return task;
  };

  /** The ids of the project's tags with these names. */
  const tagIds = async (names: string[] | undefined) => {
    if (names === undefined) return undefined;
    const tags = await services.tagService.listTags(projectId);
    return names.map(name => {
      const tag = tags.find(t => t.name === name);
      if (!tag) throw new TagNotFoundError(name);
      return tag.id;
    });
  };

  const workItemLinks = {
    milestone: number
      .nullable()
      .optional()
      .describe('Its milestone, by number. null for none.'),
    goals: z
      .array(number)
      .optional()
      .describe('The goals it serves, by number.'),
    questions: z
      .array(number)
      .optional()
      .describe('The questions it depends on, by number.'),
    tags: z
      .array(z.string())
      .optional()
      .describe("Names of the project's tags it is about."),
  };

  return [
    defineTool({
      name: 'list_tasks',
      description:
        "The project's tasks, oldest first, with where each one is. A task is a dev plan: its goal, scope, questions, milestones, goals and work items.",
      input: z.object({}),
      run: async () => {
        const tasks = await taskService.listTasks(projectId);
        if (tasks.length === 0) return 'None yet.';
        return tasks
          .map(task => `- ${task.key}: ${task.title} [${task.status}]`)
          .join('\n');
      },
    }),
    defineTool({
      name: 'get_task',
      description:
        'A task as it is now: its goal, scope, questions and their answers, milestones, goals and work items.',
      input: z.object({task: taskKey}),
      run: async ({task}) => {
        const found = await ownTask(task);
        return taskText({
          task: found,
          questions: await questionService.listQuestions(found.id),
          milestones: await milestoneService.listMilestones(found.id),
          goals: await goalService.listGoals(found.id),
          workItems: await workItemService.listWorkItems(found.id),
          columns: await services.columnService.listColumns(projectId),
          tags: await services.tagService.listTags(projectId),
        });
      },
    }),
    defineTool({
      name: 'create_task',
      description:
        'Starts a task: a dev plan for one piece of work on the project. Its goal says what is true once it is done; its scope what it covers, and what it leaves out.',
      input: z.object({
        title: z.string(),
        goal: z.string().optional(),
        scope: z.string().optional(),
      }),
      run: async input => {
        const task = await taskService.createTask(projectId, input);
        return `Created ${task.key}.`;
      },
    }),
    defineTool({
      name: 'update_task',
      description:
        "Changes a task's title, goal or scope. What isn't given stays.",
      input: z.object({
        task: taskKey,
        title: z.string().optional(),
        goal: z.string().optional(),
        scope: z.string().optional(),
      }),
      run: async ({task, ...edit}) => {
        const found = await ownTask(task);
        await taskService.updateTask(found.id, edit);
      },
    }),
    defineTool({
      name: 'ask_question',
      description:
        "Asks the person something about the task that is still to be decided. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. It doesn't wait: their answer comes later, and get_task shows it.",
      input: z.object({
        task: taskKey,
        text: z.string(),
        options: z
          .array(
            z.object({
              label: z.string(),
              description: z
                .string()
                .optional()
                .describe('What picking it means.'),
            }),
          )
          .optional(),
        multiple: z
          .boolean()
          .optional()
          .describe('Whether several options can be picked. Defaults to one.'),
      }),
      run: async ({task, ...question}) => {
        const found = await ownTask(task);
        const asked = await questionService.askQuestion(found.id, question);
        return `Asked Q${asked.number}.`;
      },
    }),
    defineTool({
      name: 'remove_question',
      description:
        'Removes a question, by number, and takes it off the work items that depended on it.',
      input: z.object({task: taskKey, number}),
      run: async ({task, number: n}) => {
        const found = await ownTask(task);
        await questionService.removeQuestion(found.id, n);
      },
    }),
    defineTool({
      name: 'add_milestone',
      description:
        "Adds a milestone to the task: a step where its work stops for the person's review.",
      input: z.object({task: taskKey, title: z.string()}),
      run: async ({task, title}) => {
        const found = await ownTask(task);
        const milestone = await milestoneService.addMilestone(found.id, title);
        return `Added M${milestone.number}.`;
      },
    }),
    defineTool({
      name: 'add_goal',
      description:
        'Adds a goal to the task: something that is true once it is done.',
      input: z.object({task: taskKey, text: z.string()}),
      run: async ({task, text}) => {
        const found = await ownTask(task);
        const goal = await goalService.addGoal(found.id, text);
        return `Added G${goal.number}.`;
      },
    }),
    defineTool({
      name: 'add_work_item',
      description:
        "Adds a work item after the task's last one: one step of its work, done in order. It starts in the board's first column.",
      input: z.object({
        task: taskKey,
        title: z.string(),
        description: z.string().optional(),
        ...workItemLinks,
      }),
      run: async ({task, tags, ...input}) => {
        const found = await ownTask(task);
        const item = await workItemService.addWorkItem(found.id, {
          ...input,
          tagIds: await tagIds(tags),
        });
        return `Added W${item.number}.`;
      },
    }),
    defineTool({
      name: 'update_work_item',
      description:
        "Changes a work item, by number. What is given replaces what it had; what isn't given stays.",
      input: z.object({
        task: taskKey,
        number,
        title: z.string().optional(),
        description: z.string().optional(),
        ...workItemLinks,
      }),
      run: async ({task, number: n, tags, ...edit}) => {
        const found = await ownTask(task);
        await workItemService.updateWorkItem(found.id, n, {
          ...edit,
          tagIds: await tagIds(tags),
        });
      },
    }),
    defineTool({
      name: 'remove_work_item',
      description: 'Removes a work item, by number.',
      input: z.object({task: taskKey, number}),
      run: async ({task, number: n}) => {
        const found = await ownTask(task);
        await workItemService.removeWorkItem(found.id, n);
      },
    }),
  ];
}

/** A task as text for an agent, with everything numbered as it is referred to. */
export function taskText({
  task,
  questions,
  milestones,
  goals,
  workItems,
  columns,
  tags,
}: {
  task: TaskState;
  questions: QuestionRecord[];
  milestones: MilestoneRecord[];
  goals: GoalRecord[];
  workItems: WorkItemRecord[];
  columns: ColumnRecord[];
  tags: TagRecord[];
}): string {
  const numberOf = <T extends {id: string; number: number}>(
    list: T[],
    prefix: string,
  ) => {
    const byId = new Map(list.map(x => [x.id, `${prefix}${x.number}`]));
    return (id: string) => byId.get(id) ?? [];
  };
  const milestone = numberOf(milestones, 'M');
  const goal = numberOf(goals, 'G');
  const question = numberOf(questions, 'Q');
  const tagName = new Map(tags.map(t => [t.id, t.name]));
  const columnName = new Map(columns.map(c => [c.id, c.name]));
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);

  return [
    `# Task ${task.key}: ${task.title}`,
    `Status: ${task.status}`,
    `Goal: ${task.goal || 'Not set.'}`,
    `Scope: ${task.scope || 'Not set.'}`,
    '',
    '## Questions',
    ...none(
      questions.flatMap(q => [
        `- Q${q.number}: ${q.text}${q.multiple ? ' (pick any)' : ''}`,
        ...q.options.map(
          (o, at) =>
            `  ${at + 1}. ${o.label}${o.description ? `: ${o.description}` : ''}`,
        ),
        q.answeredAt === null
          ? '  Not answered yet.'
          : `  Answer: ${answerText(q)}`,
      ]),
    ),
    '',
    '## Milestones',
    ...none(milestones.map(m => `- M${m.number}: ${m.title}`)),
    '',
    '## Goals',
    ...none(goals.map(g => `- G${g.number}: ${g.text}`)),
    '',
    '## Work items',
    ...none(
      workItems.flatMap(item => {
        const marks = [
          ...(item.milestoneId ? [milestone(item.milestoneId)].flat() : []),
          ...item.goalIds.flatMap(goal),
          ...item.questionIds.flatMap(question),
          ...item.tagIds.flatMap(id => tagName.get(id) ?? []),
        ];
        const column =
          item.columnId === null
            ? 'no column'
            : (columnName.get(item.columnId) ?? 'unknown column');
        return [
          `- W${item.number}: ${item.title} (${column}${item.approvedAt ? ', approved' : ''})${marks.length > 0 ? ` [${marks.join(', ')}]` : ''}`,
          ...(item.description ? [`  ${item.description}`] : []),
        ];
      }),
    ),
  ].join('\n');
}
