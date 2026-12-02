import {type BoardWorkItem, TASK_TYPES} from '@tukod/core';
import {z} from 'zod';
import {listen} from '../trpc/listen';
import {procedure, router} from '../trpc/procedure';

const byId = z.object({id: z.string()});
const byTask = z.object({taskId: z.string()});
const number = z.number().int().min(1);
const byNumber = z.object({taskId: z.string(), number});

/**
 * A work item's links: the task's parts by number, the project's tags by id.
 * Its questions are the ones its agent asks, linked as it asks them.
 */
const links = {
  milestone: number.nullable().optional(),
  goals: z.array(number).optional(),
  tagIds: z.array(z.string()).optional(),
};

/**
 * What the UI can ask of tasks and their plans: questions, milestones, goals
 * and work items. A task's parts are named by their number in it, like W3.
 * Each one hands off to its service.
 */
export const taskRouter = router({
  listTasks: procedure
    .input(z.object({projectId: z.string()}))
    .query(({ctx, input}) => ctx.taskService.listTasks(input.projectId)),
  getTask: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.taskService.getTask(input.id)),
  createTask: procedure
    .input(
      z.object({
        projectId: z.string(),
        title: z.string(),
        /** What kind of change it is: feat, fix, chore, docs, refactor or test. */
        type: z.enum(TASK_TYPES),
        goal: z.string().optional(),
        scope: z.string().optional(),
        /** The saved workflow its board is copied from. Defaults to the first. */
        workflowId: z.string().optional(),
        /** The branch its worktree starts from; the project's usual one without. */
        from: z.string().optional(),
      }),
    )
    .mutation(({ctx, input: {projectId, ...task}}) =>
      ctx.taskService.createTask(projectId, task),
    ),
  updateTask: procedure
    .input(
      z.object({
        id: z.string(),
        title: z.string().optional(),
        type: z.enum(TASK_TYPES).optional(),
        goal: z.string().optional(),
        scope: z.string().optional(),
      }),
    )
    .mutation(({ctx, input: {id, ...edit}}) =>
      ctx.taskService.updateTask(id, edit),
    ),
  cancelTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.cancelTask(input.id)),
  restoreTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.restoreTask(input.id)),
  removeTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.removeTask(input.id)),
  /**
   * Approves the task: its End chains run, then, unless `anyway`, what would
   * be lost refuses it and comes back. Approved, its folders are deleted.
   */
  approveTask: procedure
    .input(z.object({id: z.string(), anyway: z.boolean().optional()}))
    .mutation(({ctx, input}) =>
      ctx.taskService.approveTask(input.id, {anyway: input.anyway}),
    ),
  /** Everything the task changed: its combined folder from where it started. */
  taskDiff: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.worktreeService.taskDiff(input.id)),

  questions: router({
    listQuestions: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.questionService.listQuestions(input.taskId)),
    askQuestion: procedure
      .input(
        z.object({
          taskId: z.string(),
          text: z.string(),
          options: z
            .array(
              z.object({
                label: z.string(),
                description: z.string().nullable().optional(),
              }),
            )
            .optional(),
          /** Whether several options can be picked at once. */
          multiple: z.boolean().optional(),
        }),
      )
      .mutation(({ctx, input: {taskId, ...question}}) =>
        ctx.questionService.askQuestion(taskId, question),
      ),
    /**
     * Options picked, counting from 0, the person's own words, or both. A
     * question that takes one option takes at most one.
     */
    answerQuestion: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          answer: z.object({
            options: z.array(z.number().int().min(0)).optional(),
            text: z.string().optional(),
          }),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.questionService.answerQuestion(
          input.taskId,
          input.number,
          input.answer,
        ),
      ),
    removeQuestion: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.questionService.removeQuestion(input.taskId, input.number),
      ),
  }),

  milestones: router({
    listMilestones: procedure
      .input(byTask)
      .query(({ctx, input}) =>
        ctx.milestoneService.listMilestones(input.taskId),
      ),
    /** Its description is what it covers, in more words. */
    addMilestone: procedure
      .input(
        z.object({
          taskId: z.string(),
          title: z.string(),
          description: z.string().optional(),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.milestoneService.addMilestone(
          input.taskId,
          input.title,
          input.description,
        ),
      ),
    /** Changes what is given. */
    updateMilestone: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          title: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {taskId, number: n, ...edit}}) =>
        ctx.milestoneService.updateMilestone(taskId, n, edit),
      ),
    removeMilestone: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.milestoneService.removeMilestone(input.taskId, input.number),
      ),
  }),

  goals: router({
    listGoals: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.goalService.listGoals(input.taskId)),
    /** Its description is what it means, in more words. */
    addGoal: procedure
      .input(
        z.object({
          taskId: z.string(),
          text: z.string(),
          description: z.string().optional(),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.goalService.addGoal(input.taskId, input.text, input.description),
      ),
    /** Changes what is given. */
    updateGoal: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          text: z.string().optional(),
          description: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {taskId, number: n, ...edit}}) =>
        ctx.goalService.updateGoal(taskId, n, edit),
      ),
    removeGoal: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.goalService.removeGoal(input.taskId, input.number),
      ),
  }),

  workItems: router({
    listWorkItems: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.workItemService.listWorkItems(input.taskId)),
    addWorkItem: procedure
      .input(
        z.object({
          taskId: z.string(),
          title: z.string(),
          description: z.string().optional(),
          ...links,
        }),
      )
      .mutation(({ctx, input: {taskId, ...item}}) =>
        ctx.workItemService.addWorkItem(taskId, item),
      ),
    updateWorkItem: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          title: z.string().optional(),
          description: z.string().optional(),
          ...links,
        }),
      )
      .mutation(({ctx, input: {taskId, number: n, ...edit}}) =>
        ctx.workItemService.updateWorkItem(taskId, n, edit),
      ),
    /** The work item's own changes, from its folder's snapshots. */
    itemDiff: procedure.input(byNumber).query(async ({ctx, input}) => {
      const item = await ctx.workItemService.getWorkItem(
        input.taskId,
        input.number,
      );
      return ctx.worktreeService.itemDiff(item.id);
    }),
    /**
     * Everything logged for the work item, from every session that worked on
     * it, each with who it's from: a named agent's name, or tukod.
     */
    listEvents: procedure.input(byNumber).query(async ({ctx, input}) => {
      const item = await ctx.workItemService.getWorkItem(
        input.taskId,
        input.number,
      );
      const events = await ctx.sessionService.listWorkItemEvents(item.id);
      const names = await ctx.agentSessionService.authors(input.taskId, events);
      return events.map(event => ({
        ...event,
        author: names.get(event.sessionId) ?? 'tukod',
      }));
    }),
    removeWorkItem: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.workItemService.removeWorkItem(input.taskId, input.number),
      ),
  }),

  /** A work item's test cases, T1, T2, … by number in it. */
  testCases: router({
    listTestCases: procedure
      .input(byNumber)
      .query(({ctx, input}) =>
        ctx.testCaseService.listTestCases(input.taskId, input.number),
      ),
    addTestCase: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          text: z.string(),
          expected: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {taskId, number: n, ...testCase}}) =>
        ctx.testCaseService.addTestCase(taskId, n, testCase),
      ),
    updateTestCase: procedure
      .input(
        z.object({
          taskId: z.string(),
          number,
          testCase: number,
          text: z.string().optional(),
          expected: z.string().optional(),
        }),
      )
      .mutation(({ctx, input: {taskId, number: n, testCase, ...edit}}) =>
        ctx.testCaseService.updateTestCase(taskId, n, testCase, edit),
      ),
    removeTestCase: procedure
      .input(z.object({taskId: z.string(), number, testCase: number}))
      .mutation(({ctx, input}) =>
        ctx.testCaseService.removeTestCase(
          input.taskId,
          input.number,
          input.testCase,
        ),
      ),
  }),

  /** The task's board, and its work items moving along it. */
  board: router({
    /** Its columns, named agents and graph. `null` if the task has no board. */
    getBoard: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.workflowService.getBoard(input.taskId)),
    /** The task's work items by number, each with the sessions its agents work in. */
    listWorkItems: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.boardService.listWorkItems(input.taskId)),
    /**
     * The task's work items with their sessions now, and again each time
     * one is added, edited, moved or removed, or one of its agents starts or
     * stops.
     */
    watchBoard: procedure.input(byTask).subscription(async function* ({
      ctx,
      input,
      signal,
    }) {
      yield* listen<BoardWorkItem[]>(
        listener => ctx.boardService.watchBoard(input.taskId, listener),
        signal ?? new AbortController().signal,
      );
    }),
    /**
     * The person drags a work item to a column, by its id or name. The
     * workflow's Before item moved chains may refuse it, saying why.
     */
    moveWorkItem: procedure
      .input(z.object({taskId: z.string(), number, to: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.boardService.moveWorkItem(input.taskId, input.number, input.to),
      ),
    /**
     * Why each column would refuse the work item if the person dragged it
     * there, by column id: `null` where it wouldn't. Asked as a drag starts.
     */
    moveChecks: procedure
      .input(byNumber)
      .query(({ctx, input}) =>
        ctx.boardService.moveChecks(input.taskId, input.number),
      ),
    /** Sends what a stopped loop held back, and lets it go on. */
    keepGoing: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.boardService.keepGoing(input.taskId, input.number),
      ),
    /** Drops what a stopped loop held back. */
    stopHere: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.boardService.stopHere(input.taskId, input.number),
      ),
    startWorkItems: procedure
      .input(z.object({taskId: z.string(), numbers: z.array(number)}))
      .mutation(({ctx, input}) =>
        ctx.boardService.startWorkItems(input.taskId, input.numbers),
      ),
    /** In its story; the workflow's On comment added chains get it. */
    commentOnWorkItem: procedure
      .input(z.object({taskId: z.string(), number, text: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.boardService.commentOnWorkItem(
          input.taskId,
          input.number,
          input.text,
        ),
      ),
    /** Saves a copy of the task's board as a new workflow. */
    saveAsWorkflow: procedure
      .input(z.object({taskId: z.string(), name: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.workflowService.saveBoardAsWorkflow(input.taskId, input.name),
      ),
  }),
});
