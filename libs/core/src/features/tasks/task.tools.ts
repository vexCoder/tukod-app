import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  GoalRecord,
  MilestoneRecord,
  QuestionRecord,
  TagRecord,
  TestCaseRecord,
  WorkItemRecord,
} from '@tukod/infra-db';
import {z} from 'zod';
import type {BoardService} from '../boards/board.service';
import {TagNotFoundError} from '../projects/tag.errors';
import type {TagService} from '../projects/tag.service';
import {WorkflowNotFoundError} from '../workflows/workflow.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import type {GoalService} from './goal.service';
import {MilestoneNotFoundError} from './milestone.errors';
import type {MilestoneService} from './milestone.service';
import {answerText, type QuestionService} from './question.service';
import type {TestCaseService} from './test-case.service';
import {TaskNotFoundError} from './task.errors';
import {TASK_TYPES, type TaskService, type TaskState} from './task.service';
import type {WorkItemService} from './work-item.service';

/** What a task's text is put together from. */
export interface TaskTextServices {
  questionService: QuestionService;
  milestoneService: MilestoneService;
  goalService: GoalService;
  workItemService: WorkItemService;
  workflowService: WorkflowService;
  testCaseService: TestCaseService;
  tagService: TagService;
}

/** What the task tools work through. */
export interface TaskToolServices extends TaskTextServices {
  taskService: TaskService;
  boardService: BoardService;
}

/** The task as it is now, as text for an agent. See taskText. */
export async function describeTask(
  services: TaskTextServices,
  task: TaskState,
): Promise<string> {
  const workItems = await services.workItemService.listWorkItems(task.id);
  const testCases = await Promise.all(
    workItems.map(item =>
      services.testCaseService.listTestCases(task.id, item.number),
    ),
  );
  return taskText({
    task,
    questions: await services.questionService.listQuestions(task.id),
    milestones: await services.milestoneService.listMilestones(task.id),
    goals: await services.goalService.listGoals(task.id),
    workItems,
    testCases: testCases.flat(),
    columns: await services.workflowService.listBoardColumns(task.id),
    tags: await services.tagService.listTags(task.projectId),
  });
}

const taskKey = z.string().describe("The task's key, like TUK-12.");
const taskType = z
  .enum(TASK_TYPES)
  .describe(
    'What kind of change it is: feat, fix, chore, docs, refactor or test.',
  );
const number = z.number().int().min(1);

/**
 * The tools a project's session plans tasks with. Tasks are named by their
 * key, like TUK-12. Each tool can only touch the project's own tasks; another
 * project's task is refused as not found.
 */
export function taskTools(
  services: TaskToolServices,
  projectId: string,
  /** The chat they are used in, which asks the questions and hears their answers. */
  sessionId: string | null = null,
): AgentTool[] {
  const {
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    testCaseService,
    boardService,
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
        'A task as it is now: its goal, scope, questions and their answers, milestones, goals, and work items with their test cases.',
      input: z.object({task: taskKey}),
      run: async ({task}) => describeTask(services, await ownTask(task)),
    }),
    defineTool({
      name: 'create_task',
      description:
        'Starts a task: a dev plan for one piece of work on the project. Its goal says what is true once it is done; its scope what it covers, and what it leaves out. Its board is a copy of a saved workflow: the first one saved, unless another is named.',
      input: z.object({
        title: z.string(),
        type: taskType,
        goal: z.string().optional(),
        scope: z.string().optional(),
        workflow: z
          .string()
          .optional()
          .describe("The saved workflow's name its board is copied from."),
        from: z
          .string()
          .optional()
          .describe(
            "The branch its worktree starts from, as the project's rules say. Without one, the project's usual branch.",
          ),
      }),
      run: async ({workflow, ...input}) => {
        let workflowId: string | undefined;
        if (workflow !== undefined) {
          const saved = await services.workflowService.listWorkflows();
          const found = saved.find(w => w.name === workflow.trim());
          if (!found) throw new WorkflowNotFoundError(workflow);
          workflowId = found.id;
        }
        const task = await taskService.createTask(projectId, {
          ...input,
          workflowId,
        });
        return `Created ${task.key}.`;
      },
    }),
    defineTool({
      name: 'update_task',
      description:
        "Changes a task's title, type, goal or scope. What isn't given stays.",
      input: z.object({
        task: taskKey,
        title: z.string().optional(),
        type: taskType.optional(),
        goal: z.string().optional(),
        scope: z.string().optional(),
      }),
      run: async ({task, ...edit}) => {
        const found = await ownTask(task);
        await taskService.updateTask(found.id, edit);
      },
    }),
    defineTool({
      name: 'approve_task',
      description:
        "Approves a task for the person, once its work is handed over. Its workflow's End chains run first. If anything would be lost (changes in its combined folder the project's folder doesn't have, commits no branch has, or changes a work item never sent), it isn't approved, and says what; ask the person, then approve again with anyway if they say so. Approved, its folders are deleted; its branches stay.",
      input: z.object({
        task: taskKey,
        anyway: z
          .boolean()
          .optional()
          .describe('Approve it even if something would be lost.'),
      }),
      run: async ({task, anyway}) => {
        const found = await ownTask(task);
        const result = await taskService.approveTask(found.id, {anyway});
        if (result.approved) {
          return `Approved ${found.key}: its folders are deleted, its branches stay.`;
        }
        const {uncommitted, commitsOnNoBranch, unsent} = result.leftovers;
        return [
          `${found.key} isn't approved yet: this would be lost.`,
          ...(uncommitted.length > 0
            ? [
                `- Changes in the combined folder the project's folder doesn't have: ${uncommitted.join(', ')}`,
              ]
            : []),
          ...(commitsOnNoBranch > 0
            ? [
                `- ${commitsOnNoBranch} commit${commitsOnNoBranch === 1 ? '' : 's'} in the combined folder no branch has`,
              ]
            : []),
          ...unsent.map(
            u => `- W${u.number} never sent: ${u.files.join(', ')}`,
          ),
          'Ask the person. If they say to approve it anyway, call approve_task again with anyway.',
        ].join('\n');
      },
    }),
    defineTool({
      name: 'ask_question',
      description:
        "Asks the person something about the task that is still to be decided. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. It doesn't wait: their answer is sent to you here once they answer, and get_task shows it.",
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
        const asked = await questionService.askQuestion(
          found.id,
          question,
          sessionId === null ? undefined : {sessionId, workItemId: null},
        );
        return `Asked Q${asked.number}.`;
      },
    }),
    defineTool({
      name: 'remove_question',
      description: 'Removes a question, by number.',
      input: z.object({task: taskKey, number}),
      run: async ({task, number: n}) => {
        const found = await ownTask(task);
        await questionService.removeQuestion(found.id, n);
      },
    }),
    defineTool({
      name: 'add_milestone',
      description:
        "Adds a milestone to the task: a step where its work stops for the person's review. Its description says what it covers, in more words.",
      input: z.object({
        task: taskKey,
        title: z.string(),
        description: z.string().optional(),
      }),
      run: async ({task, title, description}) => {
        const found = await ownTask(task);
        const milestone = await milestoneService.addMilestone(
          found.id,
          title,
          description,
        );
        return `Added M${milestone.number}.`;
      },
    }),
    defineTool({
      name: 'update_milestone',
      description:
        "Changes a milestone's title or description, by number. What isn't given stays.",
      input: z.object({
        task: taskKey,
        number,
        title: z.string().optional(),
        description: z.string().optional(),
      }),
      run: async ({task, number: n, ...edit}) => {
        const found = await ownTask(task);
        await milestoneService.updateMilestone(found.id, n, edit);
      },
    }),
    defineTool({
      name: 'add_goal',
      description:
        'Adds a goal to the task: something that is true once it is done. Its description says what it means, in more words.',
      input: z.object({
        task: taskKey,
        text: z.string(),
        description: z.string().optional(),
      }),
      run: async ({task, text, description}) => {
        const found = await ownTask(task);
        const goal = await goalService.addGoal(found.id, text, description);
        return `Added G${goal.number}.`;
      },
    }),
    defineTool({
      name: 'update_goal',
      description:
        "Changes a goal's text or description, by number. What isn't given stays.",
      input: z.object({
        task: taskKey,
        number,
        text: z.string().optional(),
        description: z.string().optional(),
      }),
      run: async ({task, number: n, ...edit}) => {
        const found = await ownTask(task);
        await goalService.updateGoal(found.id, n, edit);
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
    defineTool({
      name: 'start_work_items',
      description:
        "Starts work items that haven't started yet, by number or by milestone, all in one go: each one moves along its board to where its agent starts on it, and the agents work at the same time. Ones already started are left as they are.",
      input: z.object({
        task: taskKey,
        items: z
          .array(number)
          .optional()
          .describe('The work items, by number.'),
        milestone: number
          .optional()
          .describe('The milestone, by number: all of its work items.'),
      }),
      run: async ({task, items = [], milestone}) => {
        const found = await ownTask(task);
        const numbers = [...items];
        if (milestone !== undefined) {
          const milestones = await milestoneService.listMilestones(found.id);
          const picked = milestones.find(m => m.number === milestone);
          if (!picked) throw new MilestoneNotFoundError(milestone);
          const all = await workItemService.listWorkItems(found.id);
          numbers.push(
            ...all.filter(i => i.milestoneId === picked.id).map(i => i.number),
          );
        }
        if (numbers.length === 0) return 'No work items were named.';
        const results = await boardService.startWorkItems(found.id, numbers);
        return results
          .map(r =>
            r.started
              ? `- W${r.number}: started.${r.reason ? ` Then: ${r.reason}` : ''}`
              : `- W${r.number}: not started. ${r.reason ?? ''}`.trimEnd(),
          )
          .join('\n');
      },
    }),
    defineTool({
      name: 'add_test_case',
      description:
        'Adds a test case to a work item: what to test, and what should happen. Its agent marks it passed or failed once the check has run.',
      input: z.object({
        task: taskKey,
        item: number.describe('The work item, by number.'),
        text: z.string().describe('What it tests.'),
        expected: z.string().describe('What should happen.'),
      }),
      run: async ({task, item, ...input}) => {
        const found = await ownTask(task);
        const added = await testCaseService.addTestCase(found.id, item, input);
        return `Added T${added.number} to W${item}.`;
      },
    }),
    defineTool({
      name: 'update_test_case',
      description:
        "Changes a work item's test case, by number. What isn't given stays.",
      input: z.object({
        task: taskKey,
        item: number.describe('The work item, by number.'),
        number,
        text: z.string().optional(),
        expected: z.string().optional(),
      }),
      run: async ({task, item, number: n, ...edit}) => {
        const found = await ownTask(task);
        await testCaseService.updateTestCase(found.id, item, n, edit);
      },
    }),
    defineTool({
      name: 'remove_test_case',
      description: "Removes a work item's test case, by number.",
      input: z.object({
        task: taskKey,
        item: number.describe('The work item, by number.'),
        number,
      }),
      run: async ({task, item, number: n}) => {
        const found = await ownTask(task);
        await testCaseService.removeTestCase(found.id, item, n);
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
  testCases = [],
  columns,
  tags,
}: {
  task: TaskState;
  questions: QuestionRecord[];
  milestones: MilestoneRecord[];
  goals: GoalRecord[];
  workItems: WorkItemRecord[];
  testCases?: TestCaseRecord[];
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
  const itemNumber = new Map(workItems.map(i => [i.id, i.number]));
  /** Which work item's agent asked the question, if one did. */
  const askedBy = (q: QuestionRecord) => {
    const n = q.workItemId === null ? undefined : itemNumber.get(q.workItemId);
    return n === undefined ? '' : ` (asked by W${n})`;
  };
  const tagName = new Map(tags.map(t => [t.id, t.name]));
  const columnName = new Map(columns.map(c => [c.id, c.name]));
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);

  return [
    `# Task ${task.key}: ${task.title}`,
    `Type: ${task.type}`,
    `Status: ${task.status}`,
    `Combined folder: ${task.worktreePath ?? 'none: its folders were removed when it was approved.'}`,
    `Goal: ${task.goal || 'Not set.'}`,
    `Scope: ${task.scope || 'Not set.'}`,
    '',
    '## Questions',
    ...none(
      questions.flatMap(q => [
        `- Q${q.number}: ${q.text}${q.multiple ? ' (pick any)' : ''}${askedBy(q)}`,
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
    ...none(
      milestones.flatMap(m => [
        `- M${m.number}: ${m.title}`,
        ...(m.description ? [`  ${m.description}`] : []),
      ]),
    ),
    '',
    '## Goals',
    ...none(
      goals.flatMap(g => [
        `- G${g.number}: ${g.text}`,
        ...(g.description ? [`  ${g.description}`] : []),
      ]),
    ),
    '',
    '## Work items',
    ...none(
      workItems.flatMap(item => {
        const marks = [
          ...(item.milestoneId ? [milestone(item.milestoneId)].flat() : []),
          ...item.goalIds.flatMap(goal),
          ...item.tagIds.flatMap(id => tagName.get(id) ?? []),
        ];
        const column =
          item.columnId === null
            ? 'no column'
            : (columnName.get(item.columnId) ?? 'unknown column');
        return [
          `- W${item.number}: ${item.title} (${column})${marks.length > 0 ? ` [${marks.join(', ')}]` : ''}`,
          ...(item.description ? [`  ${item.description}`] : []),
          ...testCases
            .filter(t => t.workItemId === item.id)
            .map(t => `  ${testCaseText(t)}`),
        ];
      }),
    ),
  ].join('\n');
}

/** A test case on one line: what it tests, what should happen, and its mark. */
export function testCaseText(testCase: TestCaseRecord): string {
  const expected = testCase.expected ? ` Expected: ${testCase.expected}` : '';
  const note = testCase.note ? `: ${testCase.note}` : '';
  return `T${testCase.number}: ${testCase.text}${expected} [${testCase.status}${note}]`;
}
