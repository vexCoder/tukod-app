import {z} from 'zod';
import {procedure, router} from '../trpc/procedure';

const byId = z.object({id: z.string()});
const byTask = z.object({taskId: z.string()});
const number = z.number().int().min(1);
const byNumber = z.object({taskId: z.string(), number});

/** A work item's links: the task's parts by number, the project's tags by id. */
const links = {
  milestone: number.nullable().optional(),
  goals: z.array(number).optional(),
  questions: z.array(number).optional(),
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
        goal: z.string().optional(),
        scope: z.string().optional(),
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
    addMilestone: procedure
      .input(z.object({taskId: z.string(), title: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.milestoneService.addMilestone(input.taskId, input.title),
      ),
    renameMilestone: procedure
      .input(z.object({taskId: z.string(), number, title: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.milestoneService.renameMilestone(
          input.taskId,
          input.number,
          input.title,
        ),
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
    addGoal: procedure
      .input(z.object({taskId: z.string(), text: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.goalService.addGoal(input.taskId, input.text),
      ),
    updateGoal: procedure
      .input(z.object({taskId: z.string(), number, text: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.goalService.updateGoal(input.taskId, input.number, input.text),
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
    /** Leaving the board's first column starts it. */
    moveWorkItem: procedure
      .input(z.object({taskId: z.string(), number, columnId: z.string()}))
      .mutation(({ctx, input}) =>
        ctx.workItemService.moveWorkItem(
          input.taskId,
          input.number,
          input.columnId,
        ),
      ),
    approveWorkItem: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.workItemService.approveWorkItem(input.taskId, input.number),
      ),
    unapproveWorkItem: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.workItemService.unapproveWorkItem(input.taskId, input.number),
      ),
    removeWorkItem: procedure
      .input(byNumber)
      .mutation(({ctx, input}) =>
        ctx.workItemService.removeWorkItem(input.taskId, input.number),
      ),
  }),
});
