import {defineTool, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import type {TaskService} from '../tasks/task.service';
import {describeTask, type TaskTextServices} from '../tasks/task.tools';
import type {WorktreeService} from '../tasks/worktree.service';
import type {AgentSessionService} from './agent-session.service';
import {WAIT_MINUTES} from './agent-session.service';
import type {BoardService} from './board.service';
import type {GraphRunner} from './graph-runner';

/** What a named agent's tools work through. */
export interface AgentToolServices {
  agentSessionService: AgentSessionService;
  boardService: BoardService;
  graphRunner: GraphRunner;
  worktreeService: WorktreeService;
  taskService: TaskService;
  textServices: TaskTextServices;
}

/** Whose tools they are. */
export interface AgentToolScope {
  sessionId: string;
  taskId: string;
  /** The work item the session is tied to; `null` for one for the whole task. */
  workItemId: string | null;
}

const number = z.number().int().min(1);

/** Most of a command's output an agent gets back. */
const MOST_OUTPUT = 20_000;

/**
 * The tools a named agent works with. They only reach its own task: its own
 * work item, and the task's others by number. One that keeps a session per
 * work item has its folder's tools too.
 */
export function agentTools(
  {
    agentSessionService,
    boardService,
    graphRunner,
    worktreeService,
    taskService,
    textServices,
  }: AgentToolServices,
  {sessionId, taskId, workItemId}: AgentToolScope,
): AgentTool[] {
  const own = async () => {
    if (workItemId === null) return null;
    return textServices.workItemService.getWorkItemById(workItemId);
  };
  const ownNumber = async () => (await own())?.number ?? null;
  const task = () => taskService.getTask(taskId);
  const itemTools: AgentTool[] =
    workItemId === null
      ? []
      : [
          defineTool({
            name: 'send_to_combined',
            description:
              "Sends your folder's changes to the task's combined folder, replacing the version you sent before. Send before you run anything. If it clashes with what other work items sent, nothing changes there: update_from_combined, fix it in your folder, and send again.",
            input: z.object({}),
            run: async () => {
              const result = await worktreeService.sendToCombined(workItemId);
              if (result.ok) {
                return 'Sent: the combined folder has your latest changes.';
              }
              if (result.conflicts.length > 0) {
                return `Not sent: it clashes in ${result.conflicts.join(', ')}. Nothing changed in the combined folder. Run update_from_combined, fix those files in your folder, then send again.`;
              }
              return `Not sent: ${result.message ?? 'it did not apply.'}`;
            },
          }),
          defineTool({
            name: 'update_from_combined',
            description:
              "Brings the task's combined folder as it is now into your folder, with what other work items sent, keeping your own changes you haven't sent on top. Where they clash, your folder gets conflict markers to fix.",
            input: z.object({}),
            run: async () => {
              const result =
                await worktreeService.updateFromCombined(workItemId);
              if (result.ok) {
                return 'Updated: your folder has the combined folder, with your unsent changes on top.';
              }
              return result.conflicts.length > 0
                ? `Updated, with conflicts to fix in: ${result.conflicts.join(', ')}.`
                : `Updated, but your unsent changes didn't all apply: ${result.message ?? ''}`;
            },
          }),
          defineTool({
            name: 'update_from_work_item',
            description:
              "Brings another work item's changes into your folder, straight from its folder as it is now, keeping your own changes. Where they clash, your folder gets conflict markers to fix. Its changes stay its own: your diff, and what you send to the combined folder, are still only yours. If it is still working, wait_for_work_item first.",
            input: z.object({
              number: number.describe('The work item, by number.'),
            }),
            run: async ({number: n}) => {
              const result = await worktreeService.updateFromWorkItem(
                workItemId,
                n,
              );
              if (result.files.length === 0) {
                return `W${n} has no changes to bring in.`;
              }
              const files = result.files.join(', ');
              if (result.ok) {
                return `Updated: your folder has W${n}'s changes to ${files}, with yours kept.`;
              }
              return result.conflicts.length > 0
                ? `Updated with W${n}'s changes to ${files}, with conflicts to fix in: ${result.conflicts.join(', ')}.`
                : `W${n}'s changes didn't all apply: ${result.message ?? ''}`;
            },
          }),
        ];

  return [
    ...itemTools,
    defineTool({
      name: 'run_in_combined',
      description:
        "Runs a command in the task's combined folder, like installing, building, type-checking or testing, once the commands asked for before it there are done. Gives back its exit code and output. Send your changes first so it runs them.",
      input: z.object({
        command: z.string().describe('The command, as you would type it.'),
      }),
      run: async ({command}) => {
        const result = await worktreeService.runInCombined(taskId, command);
        const output =
          result.output.length > MOST_OUTPUT
            ? `…${result.output.slice(-MOST_OUTPUT)}`
            : result.output;
        const how = result.timedOut
          ? 'took too long, and was stopped'
          : `exited with ${String(result.exitCode)}`;
        return `\`${command}\` ${how}. Its output:\n${output || '(none)'}`;
      },
    }),
    defineTool({
      name: 'get_task',
      description:
        'Your task as it is now: its goal, scope, questions and their answers, milestones, goals, and all its work items with their test cases.',
      input: z.object({}),
      run: async () => {
        const found = await task();
        return found ? describeTask(textServices, found) : 'The task is gone.';
      },
    }),
    defineTool({
      name: 'get_work_item',
      description:
        "One of the task's work items as it is now, your own unless you give a number: the column it is in, what its agents are doing, its outcome so far, and its test cases with their marks.",
      input: z.object({
        number: number
          .optional()
          .describe('The work item, by number. Defaults to yours.'),
      }),
      run: async ({number: n}) => {
        const which = n ?? (await ownNumber());
        if (which === null) return 'Give the work item by number.';
        return agentSessionService.describeWorkItem(taskId, which);
      },
    }),
    defineTool({
      name: 'finish_work_item',
      description:
        'Leaves a short note of what you did on the work item: the work items after it read it. It is your own work item, or, if you work on the whole task, the one this turn is about, unless you give a number. Then end your turn: ending it is what says you are done.',
      input: z.object({
        outcome: z.string().describe('What you did, shortly.'),
        number: number
          .optional()
          .describe(
            'The work item, by number. Defaults to yours, or to the one this turn is about.',
          ),
      }),
      run: async ({outcome, number: n}) => {
        await boardService.finishWorkItem(sessionId, outcome, n);
        return 'Noted. End your turn now if you are done.';
      },
    }),
    defineTool({
      name: 'set_test_result',
      description:
        "Marks one of a work item's test cases passed or failed, yours unless you give a work item, from what the tests you ran showed, with a note if there is something to say.",
      input: z.object({
        number: number.describe('The test case, by number.'),
        status: z.enum(['passed', 'failed']),
        note: z.string().optional(),
        item: number
          .optional()
          .describe('The work item, by number. Defaults to yours.'),
      }),
      run: async ({number: n, status, note, item}) => {
        const which = item ?? (await ownNumber());
        if (which === null) return 'Give the work item by number.';
        await textServices.testCaseService.setTestResult(taskId, which, n, {
          status,
          note,
        });
      },
    }),
    defineTool({
      name: 'ask_question',
      description:
        'Asks the person something about the task that is theirs to decide. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. Then end your turn: their answer is sent to you here once they answer.',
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
        const asked = await textServices.questionService.askQuestion(
          taskId,
          question,
          {sessionId, workItemId},
        );
        return `Asked Q${asked.number}. End your turn: the answer is sent to you here once the person answers.`;
      },
    }),
    defineTool({
      name: 'get_work_item_events',
      description:
        "What one of the task's work items has been through, whole and in order across every session that worked on it: what its agents were told and said, the tools they used, and its moves. Events are numbered from 1; give from and to for a part, both included. With neither you get the last 50, and with one, 50 from it.",
      input: z.object({
        number: number.describe('The work item, by number. Yours works too.'),
        from: number.optional().describe('The first event, by number.'),
        to: number.optional().describe('The last event, by number.'),
      }),
      run: ({number: n, from, to}) =>
        agentSessionService.getWorkItemEvents(taskId, n, {from, to}),
    }),
    defineTool({
      name: 'wait_for_work_item',
      description: `Waits until another of the task's work items has its agents idle; or, given a column, until it is in that column. It gives up after ${WAIT_MINUTES} minutes, and says where the work item is.`,
      input: z.object({
        number: number.describe('The work item, by number.'),
        column: z
          .string()
          .optional()
          .describe("A column's name, to wait until the work item is in it."),
      }),
      run: async ({number: n, column}) =>
        agentSessionService.waitForWorkItem(
          taskId,
          await ownNumber(),
          n,
          column,
        ),
    }),
    defineTool({
      name: 'send_to_work_item',
      description:
        "Tells the agent working on another of the task's work items something, like what you changed that it depends on. It hears it once its current turn ends. With reply, you wait for its answer and get it back.",
      input: z.object({
        number: number.describe('The work item, by number.'),
        text: z.string(),
        reply: z
          .boolean()
          .optional()
          .describe(
            `Wait for its answer: what its agent says last in the turn your message starts. Gives up after ${WAIT_MINUTES} minutes.`,
          ),
      }),
      run: async ({number: n, text, reply}) => {
        if (reply) {
          return agentSessionService.askWorkItem(
            taskId,
            await ownNumber(),
            n,
            text,
          );
        }
        await agentSessionService.sendToWorkItem(
          taskId,
          await ownNumber(),
          n,
          text,
        );
        return `Sent: W${n}'s agent hears it once its current turn ends.`;
      },
    }),
    defineTool({
      name: 'request_start',
      description:
        "Asks for another of the task's work items to be started. The workflow decides what happens: it may start it, or not.",
      input: z.object({number: number.describe('The work item, by number.')}),
      run: async ({number: n}) => {
        const item = await textServices.workItemService.getWorkItem(taskId, n);
        const from = await ownNumber();
        await graphRunner.fire(taskId, 'start_requested', {
          item,
          values: {by: from === null ? 'an agent' : `W${from}`},
        });
        return `Asked for W${n} to start: the workflow decides.`;
      },
    }),
  ];
}
