import {type BoardTask, IMPACTS, TASK_TYPES} from '@tukod/core';
import {z} from 'zod';
import {files, images} from '../trpc/inputs';
import {listen} from '../trpc/listen';
import {procedure, router} from '../trpc/procedure';

const byId = z.object({id: z.string()});
const byProject = z.object({projectId: z.string()});
const byAgent = z.object({taskId: z.string(), agentId: z.string()});
const byTask = z.object({taskId: z.string()});
const number = z.number().int().min(1);
const byNumber = z.object({taskId: z.string(), number});

/**
 * A work item's links: the task's parts by number, the project's labels by id.
 * Its questions are the ones its agent asks, linked as it asks them.
 */
const links = {
  milestone: number.nullable().optional(),
  goals: z.array(number).optional(),
  labelIds: z.array(z.string()).optional(),
};

/** What a task is for, and every place it changes. */
const plan = {
  overview: z.string().optional(),
  scope: z
    .array(
      z.object({
        /** Of one there is; a new one gets its own. */
        number: z.number().int().optional(),
        scope: z.string(),
        module: z.string(),
        changes: z.string(),
        impact: z.enum(IMPACTS),
        notes: z.string(),
      }),
    )
    .optional(),
  leftOut: z.string().optional(),
  /** The tasks that must be done first, by id. */
  needs: z.array(z.string()).optional(),
};

/** The env a task has, and its versions of the project's files: `null` for Default. */
const taskFiles = {
  envId: z.string().nullable().optional(),
  files: z
    .array(z.object({fileId: z.string(), versionId: z.string().nullable()}))
    .optional(),
};

/** A line of a diff, by its number in the file before or after. */
const anchor = z.object({side: z.enum(['old', 'new']), line: number});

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
  /** What it needs done first, what waits for it, and what it has to do with. */
  listLinks: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.taskLinkService.linksOf(input.id)),
  createTask: procedure
    .input(
      z.object({
        projectId: z.string(),
        title: z.string(),
        /** What kind of change it is: feat, fix, chore, docs, refactor or test. */
        type: z.enum(TASK_TYPES),
        ...plan,
        /** The branch its worktree starts from; the project's usual one without. */
        from: z.string().optional(),
        ...taskFiles,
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
        ...plan,
      }),
    )
    .mutation(({ctx, input: {id, ...edit}}) =>
      ctx.taskService.updateTask(id, edit),
    ),
  /**
   * Gives it another env, `null` for Default, or other versions of its files,
   * in its folder at once. What isn't given stays.
   */
  setFiles: procedure
    .input(z.object({id: z.string(), ...taskFiles}))
    .mutation(({ctx, input: {id, ...files}}) =>
      ctx.taskFilesService.setFiles(id, files, {kind: 'person'}),
    ),
  cancelTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.cancelTask(input.id)),
  restoreTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.restoreTask(input.id)),
  /**
   * Takes it off the board, keeping its history: its folder goes. Settles
   * once it is gone; while it runs, and if it fails, its card says so.
   */
  archiveTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.archiveTask(input.id)),
  /** Deletes it with its folder and its history, as archiveTask does. */
  deleteTask: procedure
    .input(byId)
    .mutation(({ctx, input}) => ctx.taskService.deleteTask(input.id)),
  /**
   * Everything the task changed, from where it started to its folder now,
   * with the work items each changed part belongs to.
   */
  taskDiff: procedure
    .input(byId)
    .query(({ctx, input}) => ctx.worktreeService.taskDiff(input.id)),
  /** A file's text as it is at one side of the task's diff, by its blob there. */
  fileText: procedure
    .input(z.object({id: z.string(), blob: z.string().regex(/^[0-9a-f]+$/)}))
    .query(({ctx, input}) =>
      ctx.worktreeService.fileText(input.id, input.blob),
    ),
  /**
   * Everything that happened in the task, from all its sessions, each with
   * who it's from: a named agent's name, or tukod.
   */
  listEvents: procedure.input(byId).query(async ({ctx, input}) => {
    const events = await ctx.sessionService.listTaskEvents(input.id);
    const names = await ctx.agentSessionService.authors(input.id, events);
    return events.map(event => ({
      ...event,
      author: names.get(event.sessionId) ?? 'tukod',
    }));
  }),

  questions: router({
    listQuestions: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.questionService.listQuestions(input.taskId)),
    /**
     * What a chat asked and the person still has in front of them: what is
     * open, and what they picked that it hasn't heard yet. In the order asked.
     */
    listChatQuestions: procedure
      .input(z.object({sessionId: z.string()}))
      .query(({ctx, input}) =>
        ctx.questionService.listChatQuestions(input.sessionId),
      ),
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
     * question that takes one option takes at most one. `together` is for
     * one answered in the chat that asked: it hears its answers in one
     * message, once each of its questions is answered or skipped.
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
          together: z.boolean().optional(),
        }),
      )
      .mutation(({ctx, input}) =>
        ctx.questionService.answerQuestion(
          input.taskId,
          input.number,
          input.answer,
          {together: input.together},
        ),
      ),
    /** Leaves it for later in the chat that asked. It stays open on the task. */
    skipQuestion: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.questionService.skipQuestion(input.taskId, input.number),
      ),
    removeQuestion: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.questionService.removeQuestion(input.taskId, input.number),
      ),
  }),

  /** What the person says about lines of its changes, for its agents to read. */
  codeComments: router({
    listComments: procedure
      .input(byTask)
      .query(({ctx, input}) =>
        ctx.codeCommentService.listComments(input.taskId),
      ),
    addComment: procedure
      .input(
        z.object({
          taskId: z.string(),
          path: z.string(),
          /** The lines it is about, as they are now. */
          place: z.object({
            from: anchor,
            to: anchor,
            numbers: z.object({from: number, to: number}),
            lines: z.array(z.string()).min(1),
          }),
          /** The work item whose lines they are, by number. */
          item: number.nullable(),
          text: z.string(),
        }),
      )
      .mutation(({ctx, input: {taskId, ...comment}}) =>
        ctx.codeCommentService.addComment(taskId, comment),
      ),
    /** It is open again, if it was done. */
    editComment: procedure
      .input(z.object({taskId: z.string(), number, text: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.codeCommentService.editComment(
          input.taskId,
          input.number,
          input.text,
        ),
      ),
    removeComment: procedure
      .input(z.object({taskId: z.string(), number}))
      .mutation(({ctx, input}) =>
        ctx.codeCommentService.removeComment(input.taskId, input.number),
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

  /** A project's board, and its tasks moving along it. */
  board: router({
    /** Its columns, named agents and graph. `null` if it has no workflow. */
    getBoard: procedure
      .input(byProject)
      .query(({ctx, input}) => ctx.workflowService.boardOf(input.projectId)),
    /** The project's tasks by number, each with everything its card says. */
    listTasks: procedure
      .input(byProject)
      .query(({ctx, input}) => ctx.boardService.listTasks(input.projectId)),
    /**
     * The project's tasks now, and again each time one is added, edited,
     * moved or removed, or one of its agents starts or stops.
     */
    watchBoard: procedure.input(byProject).subscription(async function* ({
      ctx,
      input,
      signal,
    }) {
      yield* listen<BoardTask[]>(
        listener => ctx.boardService.watchBoard(input.projectId, listener),
        signal ?? new AbortController().signal,
      );
    }),
    /**
     * The person drags a task to a column, by its id or name. The workflow's
     * On before move chains may refuse it, saying why.
     */
    moveTask: procedure
      .input(z.object({taskId: z.string(), to: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.boardService.moveTask(input.taskId, input.to),
      ),
    /**
     * Why each column would refuse the task if the person dragged it there,
     * by column id: `null` where it wouldn't. Asked as a drag starts.
     */
    moveChecks: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.boardService.moveChecks(input.taskId)),
    /** In its activity; the agents it names answer it, or the last one on the task. */
    commentOnTask: procedure
      .input(z.object({taskId: z.string(), text: z.string(), images, files}))
      .mutation(async ({ctx, input}) =>
        ctx.boardService.commentOnTask(
          input.taskId,
          input.text,
          input.images,
          await ctx.sentFileService.findFiles(input.taskId, input.files ?? []),
        ),
      ),
    /** The name of the agent that would answer a comment that names none; `null` if none can. */
    answererOf: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.boardService.answererOf(input.taskId)),
    /**
     * The person asks for changes: work items to do again, each with what to
     * change, or a change to the whole task. They go to the agents that did
     * them, which it names; with none yet, they are kept until work starts.
     */
    requestChanges: procedure
      .input(
        z.object({
          taskId: z.string(),
          items: z.array(z.object({number, text: z.string()})).optional(),
          text: z.string().optional(),
          /** The code comments that are in it, by number. */
          comments: z.array(number).optional(),
        }),
      )
      .mutation(async ({ctx, input: {taskId, comments = [], ...request}}) => {
        const outcome = await ctx.boardService.requestChanges(taskId, request);
        await ctx.codeCommentService.markAsked(taskId, comments);
        return outcome;
      }),
    /** The person stops one of its agents, keeping its changes. */
    stopAgent: procedure
      .input(byAgent)
      .mutation(({ctx, input}) =>
        ctx.boardService.stopAgent(input.taskId, input.agentId),
      ),
    /** Has an agent that stopped go on. Gives why it can't, or `null`. */
    continueAgent: procedure
      .input(byAgent)
      .mutation(({ctx, input}) =>
        ctx.boardService.continueAgent(input.taskId, input.agentId),
      ),
    /** What archiving or deleting it now would lose, and who still works on it. */
    wouldLose: procedure
      .input(byTask)
      .query(({ctx, input}) => ctx.boardService.wouldLose(input.taskId)),
    /** Puts the project, and each of its tasks, on another saved workflow. */
    useWorkflow: procedure
      .input(z.object({projectId: z.string(), workflowId: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.boardService.useWorkflow(input.projectId, input.workflowId),
      ),
  }),
});
