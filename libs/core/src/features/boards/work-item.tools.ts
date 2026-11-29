import {defineTool, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import {describeTask, type TaskTextServices} from '../tasks/task.tools';
import type {BoardService} from './board.service';
import {
  WAIT_MINUTES,
  type WorkItemSessionService,
} from './work-item-session.service';

/** What a work item's tools work through. */
export interface WorkItemToolServices {
  workItemSessionService: WorkItemSessionService;
  boardService: BoardService;
  textServices: TaskTextServices;
}

const number = z.number().int().min(1);

/**
 * The tools a work item's session works with. They only reach its own task:
 * its own work item, and the task's others by number.
 */
export function workItemTools(
  {workItemSessionService, boardService, textServices}: WorkItemToolServices,
  {sessionId, workItemId}: {sessionId: string; workItemId: string},
): AgentTool[] {
  const scope = () => workItemSessionService.scope(workItemId);

  return [
    defineTool({
      name: 'get_task',
      description:
        'Your task as it is now: its goal, scope, questions and their answers, milestones, goals, and all its work items with their test cases.',
      input: z.object({}),
      run: async () => describeTask(textServices, (await scope()).task),
    }),
    defineTool({
      name: 'get_work_item',
      description:
        "One of the task's work items as it is now, your own unless you give a number: the column it is in, what its agent is doing, its outcome so far, and its test cases with their marks.",
      input: z.object({
        number: number
          .optional()
          .describe('The work item, by number. Defaults to yours.'),
      }),
      run: ({number: n}) =>
        workItemSessionService.describeWorkItem(workItemId, n),
    }),
    defineTool({
      name: 'finish_work_item',
      description:
        'Says your part of the work item is done, with a short note of what you did. tukod runs the checks now and tells you how they went. If they pass, the work item moves on once your turn ends; if one fails, fix it and call this again.',
      input: z.object({
        outcome: z.string().describe('What you did, shortly.'),
      }),
      run: async ({outcome}) => {
        const {next, failure, checks} = await boardService.finishWorkItem(
          sessionId,
          outcome,
        );
        const ran = checks.map(
          c =>
            `The check \`${c.command}\` ${c.exitCode === 0 ? 'passed' : c.timedOut ? 'took too long' : `failed with exit code ${c.exitCode}`}. Its output:\n${c.output || '(none)'}`,
        );
        const said = failure
          ? `It can't move on: ${failure.message} Fix it, then call finish_work_item again.`
          : next
            ? `It moves to "${next}" once your turn ends. Mark each test case with set_test_result first.`
            : 'Saved. Nothing moves it on from this column: the person will.';
        return [...ran, said].join('\n\n');
      },
    }),
    defineTool({
      name: 'set_test_result',
      description:
        "Marks one of your work item's test cases passed or failed, from what the check showed, with a note if there is something to say.",
      input: z.object({
        number: number.describe('The test case, by number.'),
        status: z.enum(['passed', 'failed']),
        note: z.string().optional(),
      }),
      run: async ({number: n, status, note}) => {
        const {task, item} = await scope();
        await textServices.testCaseService.setTestResult(
          task.id,
          item.number,
          n,
          {
            status,
            note,
          },
        );
      },
    }),
    defineTool({
      name: 'ask_question',
      description:
        "Asks the person something about the task that is theirs to decide. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. It doesn't wait: their answer comes later, and get_task shows it.",
      input: z.object({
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
      run: async question => {
        const {task, item} = await scope();
        const asked = await textServices.questionService.askQuestion(
          task.id,
          question,
        );
        await textServices.workItemService.updateWorkItem(
          task.id,
          item.number,
          {
            questions: [
              ...(await linkedQuestions(
                textServices,
                task.id,
                item.questionIds,
              )),
              asked.number,
            ],
          },
        );
        return `Asked Q${asked.number}.`;
      },
    }),
    defineTool({
      name: 'get_work_item_events',
      description:
        "What one of the task's work items has been through, whole and in order across all its sessions: what its agents were told and said, the tools they used, its checks and its moves. Events are numbered from 1; give from and to for a part, both included. With neither you get the last 50, and with one, 50 from it.",
      input: z.object({
        number: number.describe('The work item, by number. Yours works too.'),
        from: number.optional().describe('The first event, by number.'),
        to: number.optional().describe('The last event, by number.'),
      }),
      run: async ({number: n, from, to}) => {
        const {task} = await scope();
        return workItemSessionService.getWorkItemEvents(task.id, n, {
          from,
          to,
        });
      },
    }),
    defineTool({
      name: 'wait_for_work_item',
      description: `Waits until another of the task's work items has its agent idle, with no move waiting; or, given a column, until it is in that column. It gives up after ${WAIT_MINUTES} minutes, and says where the work item is.`,
      input: z.object({
        number: number.describe('The work item, by number.'),
        column: z
          .string()
          .optional()
          .describe("A column's name, to wait until the work item is in it."),
      }),
      run: ({number: n, column}) =>
        workItemSessionService.waitForWorkItem(workItemId, n, column),
    }),
    defineTool({
      name: 'send_to_work_item',
      description:
        "Tells the agent working on another of the task's work items something, like what you changed that it depends on. It hears it once its current turn ends.",
      input: z.object({
        number: number.describe('The work item, by number.'),
        text: z.string(),
      }),
      run: async ({number: n, text}) => {
        await workItemSessionService.sendToWorkItem(workItemId, n, text);
        return `Sent: W${n}'s agent hears it once its current turn ends.`;
      },
    }),
    defineTool({
      name: 'task_merged',
      description:
        "Says the task's work is merged. Its worktree is removed once your turn ends, with any changes left in it; its branches stay, with their commits.",
      input: z.object({}),
      run: async () => {
        const path = await workItemSessionService.taskMerged(
          sessionId,
          workItemId,
        );
        return `The worktree at ${path} is removed once your turn ends.`;
      },
    }),
  ];
}

/** The numbers of the task's questions with these ids. */
async function linkedQuestions(
  services: TaskTextServices,
  taskId: string,
  ids: string[],
): Promise<number[]> {
  const questions = await services.questionService.listQuestions(taskId);
  return questions.filter(q => ids.includes(q.id)).map(q => q.number);
}
