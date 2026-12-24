import {defineTool, type AgentTool} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  GoalRecord,
  MilestoneRecord,
  QuestionRecord,
  LabelRecord,
  TestCaseRecord,
  WorkItemRecord,
} from '@tukod/infra-db';
import {z} from 'zod';
import type {BoardService} from '../boards/board.service';
import {LIST_ENVS, taskFilesShape} from '../files/files.tools';
import type {TaskFilesService} from '../files/task-files.service';
import {LabelNotFoundError} from '../projects/label.errors';
import type {LabelService} from '../projects/label.service';
import type {WorkflowService} from '../workflows/workflow.service';
import type {GoalService} from './goal.service';
import type {MilestoneService} from './milestone.service';
import {answerText, type QuestionService} from './question.service';
import {
  ANSWER_FOR,
  answerShape,
  askShape,
  changeShape,
  questionNumber,
  recordAnswer,
} from './question.tools';
import {needsShape, planShape, scopeText} from './scope';
import {commentsShape, describeComments} from './code-comment.tools';
import type {CodeCommentService} from './code-comment.service';
import type {TestCaseService} from './test-case.service';
import {TaskNotFoundError} from './task.errors';
import type {LinkedTask, TaskLinks, TaskLinkService} from './task-link.service';
import {TASK_TYPES, type TaskService} from './task.service';
import type {TaskState} from './task-state';
import type {WorkItemService} from './work-item.service';

/** What a task's text is put together from. */
export interface TaskTextServices {
  questionService: QuestionService;
  milestoneService: MilestoneService;
  goalService: GoalService;
  workItemService: WorkItemService;
  workflowService: WorkflowService;
  testCaseService: TestCaseService;
  labelService: LabelService;
  taskLinkService: Pick<TaskLinkService, 'linksOf'>;
  codeCommentService: Pick<
    CodeCommentService,
    'listComments' | 'finishComment'
  >;
}

/** What the task tools work through. */
export interface TaskToolServices extends TaskTextServices {
  taskService: TaskService;
  boardService: BoardService;
  taskFilesService: TaskFilesService;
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
    columns: await services.workflowService.columnsOf(task.projectId),
    labels: await services.labelService.listLabels(task.projectId),
    links: await services.taskLinkService.linksOf(task.id),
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
    taskFilesService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    testCaseService,
  } = services;

  /** The task with this key, if it is this project's. */
  const ownTask = async (key: string): Promise<TaskState> => {
    const task = await taskService.getTaskByKey(projectId, key);
    if (task === null) throw new TaskNotFoundError(key);
    return task;
  };

  /** The ids of the project's tasks with these keys. */
  const taskIds = async (keys: string[] | undefined) =>
    keys && Promise.all(keys.map(async key => (await ownTask(key)).id));

  /** The ids of the project's labels with these names. */
  const labelIds = async (names: string[] | undefined) => {
    if (names === undefined) return undefined;
    const labels = await services.labelService.listLabels(projectId);
    return names.map(name => {
      const label = labels.find(t => t.name === name);
      if (!label) throw new LabelNotFoundError(name);
      return label.id;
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
    labels: z
      .array(z.string())
      .optional()
      .describe("Names of the project's labels it is about."),
  };

  return [
    defineTool({
      name: 'list_tasks',
      description:
        "The project's tasks, oldest first, with where each one is. A task is a dev plan: its overview, scope, questions, milestones, goals and work items.",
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
        'A task as it is now: its overview, scope, questions and their answers, milestones, goals, and work items with their test cases.',
      input: z.object({task: taskKey}),
      run: async ({task}) => describeTask(services, await ownTask(task)),
    }),
    defineTool({
      name: 'list_comments',
      description:
        "The person's comments on lines of a task's changes, numbered C1, C2 and so on, each with its file and lines. Its own agents do what they ask.",
      input: z.object({task: taskKey, ...commentsShape}),
      run: async ({task, all}) =>
        describeComments(
          services.codeCommentService,
          (await ownTask(task)).id,
          {all},
        ),
    }),
    defineTool({
      name: 'create_task',
      description:
        'Starts a task: a dev plan for one piece of work on the project. Its overview says what it is for; its scope every place it changes. It starts in the first column of the board, and nothing is done on it until it is moved on.',
      input: z.object({
        title: z.string(),
        type: taskType,
        ...planShape,
        ...needsShape,
        from: z
          .string()
          .optional()
          .describe(
            "The branch its folder starts from, as the project's rules say. Without one, the project's usual branch.",
          ),
        ...taskFilesShape,
      }),
      run: async input => {
        const {env, files, left_out: leftOut, needs, ...plan} = input;
        const task = await taskService.createTask(
          projectId,
          {
            ...plan,
            leftOut,
            needs: await taskIds(needs),
            ...(await taskFilesService.idsOf(projectId, {env, files})),
          },
          {kind: 'chat'},
        );
        return `Created ${task.key}.`;
      },
    }),
    defineTool({
      name: 'update_task',
      description:
        "Changes a task's title, type, overview, scope, what it leaves out or needs done first, or the env and files its folder has. What isn't given stays.",
      input: z.object({
        task: taskKey,
        title: z.string().optional(),
        type: taskType.optional(),
        ...planShape,
        ...needsShape,
        ...taskFilesShape,
      }),
      run: async ({task, env, files, left_out: leftOut, needs, ...edit}) => {
        const found = await ownTask(task);
        const picked = await taskFilesService.idsOf(projectId, {env, files});
        await taskService.updateTask(found.id, {
          ...edit,
          leftOut,
          needs: await taskIds(needs),
        });
        await taskFilesService.setFiles(found.id, picked, {kind: 'chat'});
      },
    }),
    defineTool({
      name: 'list_envs',
      description: `${LIST_ENVS} With a task, also which of them it has.`,
      input: z.object({task: taskKey.optional()}),
      run: async ({task}) =>
        taskFilesService.describe(
          projectId,
          task === undefined ? undefined : await ownTask(task),
        ),
    }),
    defineTool({
      name: 'ask_question',
      description:
        "Asks the person something about the task that is still to be decided. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. It doesn't wait: they answer here in the chat, one question at a time, or on the task. End your turn once you have asked what you need: their answers are sent to you together, and get_task shows them. Don't list the same questions in your reply too.",
      input: z.object({
        task: taskKey,
        ...askShape,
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
      name: 'answer_question',
      description: `${ANSWER_FOR} It isn't sent back to you.`,
      input: z.object({task: taskKey, number: questionNumber, ...answerShape}),
      run: async ({task, number: n, ...answer}) => {
        const found = await ownTask(task);
        await recordAnswer(questionService, found.id, n, answer, sessionId);
        return `Recorded the answer to Q${n}.`;
      },
    }),
    defineTool({
      name: 'change_question',
      description:
        "Changes what an open question asks, or its options, as when talking it over made it a different one. What you don't give stays.",
      input: z.object({task: taskKey, number: questionNumber, ...changeShape}),
      run: async ({task, number: n, ...edit}) => {
        const found = await ownTask(task);
        await questionService.changeQuestion(found.id, n, edit);
      },
    }),
    defineTool({
      name: 'remove_question',
      description:
        'Removes a question, by number, as when talking settled that it needs no answer.',
      input: z.object({task: taskKey, number}),
      run: async ({task, number: n}) => {
        const found = await ownTask(task);
        await questionService.removeQuestion(
          found.id,
          n,
          sessionId ?? undefined,
        );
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
        "Adds a work item after the task's last one: one step of its work. They are done one at a time, in order, each on top of the ones before.",
      input: z.object({
        task: taskKey,
        title: z.string(),
        description: z.string().optional(),
        ...workItemLinks,
      }),
      run: async ({task, labels, ...input}) => {
        const found = await ownTask(task);
        const item = await workItemService.addWorkItem(found.id, {
          ...input,
          labelIds: await labelIds(labels),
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
      run: async ({task, number: n, labels, ...edit}) => {
        const found = await ownTask(task);
        await workItemService.updateWorkItem(found.id, n, {
          ...edit,
          labelIds: await labelIds(labels),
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
      name: 'add_test_case',
      description:
        'Adds a test case to a work item: what to test, and what should happen. Its agent marks it passed or failed once it has checked it.',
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
  labels,
  links = {needs: [], waitedBy: [], related: []},
}: {
  task: TaskState;
  questions: QuestionRecord[];
  milestones: MilestoneRecord[];
  goals: GoalRecord[];
  workItems: WorkItemRecord[];
  testCases?: TestCaseRecord[];
  columns: ColumnRecord[];
  labels: LabelRecord[];
  links?: TaskLinks;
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
  const labelName = new Map(labels.map(t => [t.id, t.name]));
  const column = columns.find(c => c.id === task.columnId);
  const none = (lines: string[]) => (lines.length > 0 ? lines : ['None yet.']);

  return [
    `# Task ${task.key}: ${task.title}`,
    `Type: ${task.type}`,
    `Status: ${task.status}${column ? `, in the column "${column.name}"` : ''}`,
    `Folder: ${task.worktreePath ?? 'none: it was removed when the task was archived.'}`,
    `Overview: ${task.overview || 'Not set.'}`,
    ...(links.needs.length > 0
      ? [`Needs these done first: ${links.needs.map(linkText).join('; ')}`]
      : []),
    ...(links.waitedBy.length > 0
      ? [`These wait for it: ${links.waitedBy.map(linkText).join('; ')}`]
      : []),
    ...(links.related.length > 0
      ? [
          `Related: ${links.related
            .slice(0, RELATED)
            .map(link => `${linkText(link)}, ${lowered(link.why)}`)
            .join('; ')}`,
        ]
      : []),
    '',
    '## Scope',
    ...none(task.scope.map(row => `- ${scopeText(row)}`)),
    ...(task.leftOut ? [`Left out: ${task.leftOut}`] : []),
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
          ...item.labelIds.flatMap(id => labelName.get(id) ?? []),
        ];
        return [
          `- W${item.number}: ${item.title} (${STATUS_TEXT[item.status]})${marks.length > 0 ? ` [${marks.join(', ')}]` : ''}`,
          ...(item.description ? [`  ${item.description}`] : []),
          ...(item.request ? [`  To change: ${item.request}`] : []),
          ...(item.outcome ? [`  Outcome: ${item.outcome}`] : []),
          ...testCases
            .filter(t => t.workItemId === item.id)
            .map(t => `  ${testCaseText(t)}`),
        ];
      }),
    ),
  ].join('\n');
}

/** How many related tasks an agent is told of. */
const RELATED = 5;

/** Another task, for an agent: `TUK-9 "Keep people signed in" [in_progress]`. */
const linkText = ({key, title, status}: LinkedTask) =>
  `${key} "${title}" [${status}]`;

const lowered = (words: string) =>
  `${words.charAt(0).toLowerCase()}${words.slice(1)}`;

/**
 * What is planned for a task, line by line: each under a key that stays the
 * same when what it says changes. How far its work is isn't in it.
 */
export async function taskPlan(
  services: TaskTextServices,
  task: TaskState,
): Promise<Record<string, string>> {
  const [questions, milestones, goals, workItems, {needs}] = await Promise.all([
    services.questionService.listQuestions(task.id),
    services.milestoneService.listMilestones(task.id),
    services.goalService.listGoals(task.id),
    services.workItemService.listWorkItems(task.id),
    services.taskLinkService.linksOf(task.id),
  ]);
  const testCases = await Promise.all(
    workItems.map(item =>
      services.testCaseService.listTestCases(task.id, item.number),
    ),
  );
  const more = (description: string) => (description ? `. ${description}` : '');
  return Object.fromEntries([
    ['task.title', `Title: ${task.title}`],
    ['task.overview', `Overview: ${task.overview || 'Not set.'}`],
    ...task.scope.map(row => [`S${row.number}`, scopeText(row)]),
    ...(task.leftOut ? [['task.leftOut', `Left out: ${task.leftOut}`]] : []),
    ...needs.map(need => [
      `needs.${need.key}`,
      `Needs done first: ${linkText(need)}`,
    ]),
    ...questions.flatMap(q => [
      [`Q${q.number}`, `Q${q.number}: ${q.text}`],
      ...(q.answeredAt === null
        ? []
        : [
            [`Q${q.number}.answer`, `Answer to Q${q.number}: ${answerText(q)}`],
          ]),
    ]),
    ...milestones.map(m => [
      `M${m.number}`,
      `M${m.number}: ${m.title}${more(m.description)}`,
    ]),
    ...goals.map(g => [
      `G${g.number}`,
      `G${g.number}: ${g.text}${more(g.description)}`,
    ]),
    ...workItems.flatMap((item, at) => {
      const name = `W${item.number}`;
      return [
        [
          name,
          // One made from a short comment says the same twice.
          `${name}: ${item.title}${item.description === item.title ? '' : more(item.description)}`,
        ],
        ...(item.request === null
          ? []
          : [[`${name}.request`, `${name}, to change: ${item.request}`]]),
        ...(testCases[at] ?? []).map(t => [
          `${name}.T${t.number}`,
          `${name}'s test case T${t.number}: ${t.text}${t.expected ? ` Expected: ${t.expected}` : ''}`,
        ]),
      ];
    }),
  ]);
}

/** How far a work item is, in words. */
export const STATUS_TEXT: Record<WorkItemRecord['status'], string> = {
  todo: 'to do',
  active: 'being done now',
  done: 'done',
};

/** A test case on one line: what it tests, what should happen, and its mark. */
export function testCaseText(testCase: TestCaseRecord): string {
  const expected = testCase.expected ? ` Expected: ${testCase.expected}` : '';
  const note = testCase.note ? `: ${testCase.note}` : '';
  return `T${testCase.number}: ${testCase.text}${expected} [${testCase.status}${note}]`;
}
