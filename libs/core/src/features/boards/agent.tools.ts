import {defineTool, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import type {SessionService} from '../sessions/session.service';
import {LIST_ENVS, taskFilesShape} from '../files/files.tools';
import type {TaskFilesService} from '../files/task-files.service';
import type {TaskService} from '../tasks/task.service';
import {
  ANSWER_FOR,
  answerShape,
  askShape,
  changeShape,
  questionNumber,
  recordAnswer,
} from '../tasks/question.tools';
import {commentsShape, describeComments} from '../tasks/code-comment.tools';
import {needsShape, planShape} from '../tasks/scope';
import {TaskNotFoundError} from '../tasks/task.errors';
import {describeTask, type TaskTextServices} from '../tasks/task.tools';
import type {AgentSessionService} from './agent-session.service';
import type {BoardService} from './board.service';

/** What a named agent's tools work through. */
export interface AgentToolServices {
  agentSessionService: AgentSessionService;
  boardService: BoardService;
  sessionService: SessionService;
  taskService: TaskService;
  taskFilesService: TaskFilesService;
  textServices: TaskTextServices;
}

/** Whose tools they are. */
export interface AgentToolScope {
  sessionId: string;
  taskId: string;
  /** The agent's name in its workflow, like Build. */
  agentName: string;
}

const number = z.number().int().min(1);

const WHICH = 'The work item, by number. Defaults to the one that is on.';

/**
 * The tools a named agent works with. They only reach its own task: the work
 * item that is on, and the others by number.
 */
export function agentTools(
  {
    agentSessionService,
    boardService,
    sessionService,
    taskService,
    taskFilesService,
    textServices,
  }: AgentToolServices,
  {sessionId, taskId, agentName}: AgentToolScope,
): AgentTool[] {
  /** The number of the work item that is on. */
  const own = async (): Promise<number | null> => {
    const id = sessionService.currentItem(sessionId);
    if (id === null) return null;
    const item = await textServices.workItemService.getWorkItemById(id);
    return item?.number ?? null;
  };

  /** The ids of the tasks with these keys, in its own task's project. */
  const idsOf = async (keys: string[]): Promise<string[]> => {
    const task = await taskService.getTask(taskId);
    if (task === null) throw new TaskNotFoundError(taskId);
    return Promise.all(
      keys.map(async key => {
        const found = await taskService.getTaskByKey(task.projectId, key);
        if (found === null) throw new TaskNotFoundError(key);
        return found.id;
      }),
    );
  };

  return [
    defineTool({
      name: 'get_task',
      description:
        'Your task as it is now: its overview, scope, questions and their answers, milestones, goals, and all its work items with their test cases.',
      input: z.object({}),
      run: async () => {
        const found = await taskService.getTask(taskId);
        return found ? describeTask(textServices, found) : 'The task is gone.';
      },
    }),
    defineTool({
      name: 'update_task',
      description:
        "Changes what your task says it is for and what it changes: its overview, its scope, what it leaves out and what it needs done first. What isn't given stays. Rewrite what is there rather than adding to its end, and keep what the person wrote.",
      input: z.object({...planShape, ...needsShape}),
      run: async ({left_out: leftOut, needs, ...edit}) => {
        await taskService.updateTask(taskId, {
          ...edit,
          leftOut,
          needs: needs && (await idsOf(needs)),
        });
      },
    }),
    defineTool({
      name: 'list_envs',
      description: `${LIST_ENVS} It says which of them your task has.`,
      input: z.object({}),
      run: async () => {
        const found = await taskService.getTask(taskId);
        return found
          ? taskFilesService.describe(found.projectId, found)
          : 'The task is gone.';
      },
    }),
    defineTool({
      name: 'use_env',
      description:
        "Gives your task's folder another env, or other versions of the project's files, in place of what it has. What runs there reads them the next time you start it. What isn't given stays.",
      input: z.object(taskFilesShape),
      run: async names => {
        const found = await taskService.getTask(taskId);
        if (found === null) return 'The task is gone.';
        await taskFilesService.setFiles(
          taskId,
          await taskFilesService.idsOf(found.projectId, names),
          {kind: 'agent', name: agentName},
        );
        return 'They are in your folder now.';
      },
    }),
    defineTool({
      name: 'get_work_item',
      description:
        "One of the task's work items as it is now: whether it's done, what was asked to change in it, its outcome so far, and its test cases with their marks.",
      input: z.object({number: number.optional().describe(WHICH)}),
      run: async ({number: n}) => {
        const which = n ?? (await own());
        if (which === null) return 'Give the work item by number.';
        return agentSessionService.describeWorkItem(taskId, which);
      },
    }),
    defineTool({
      name: 'add_work_item',
      description:
        "Adds a work item after the task's last one: one step of its work, for when no work item covers what you're to do.",
      input: z.object({title: z.string(), description: z.string().optional()}),
      run: async input => {
        const item = await boardService.addWorkItem(sessionId, input);
        return `Added W${item.number}.`;
      },
    }),
    defineTool({
      name: 'start_work_item',
      description:
        "Turns one of the task's work items on, before you change any of the project's code for it. What changes in the folder until you finish it counts as its work. Only one can be on at a time.",
      input: z.object({number: number.describe('The work item, by number.')}),
      run: async ({number: n}) => {
        await boardService.startWorkItem(sessionId, n);
        return `${await agentSessionService.describeWorkItem(taskId, n)}\n\nIt is on now. Finish it with finish_work_item once it is done.`;
      },
    }),
    defineTool({
      name: 'finish_work_item',
      description:
        'Turns the work item that is on off, once it is done, with a short note of what you did: the ones after it read it.',
      input: z.object({
        outcome: z.string().describe('What you did, shortly.'),
        number: number.optional().describe(WHICH),
      }),
      run: async ({outcome, number: n}) => {
        const {item, asked} = await boardService.finishWorkItem(
          sessionId,
          outcome,
          n,
        );
        return asked === null
          ? `W${item.number} is done.`
          : `W${item.number} isn't done yet: this was asked to change in it since you started it. Start it again and do that too.\n${asked}`;
      },
    }),
    defineTool({
      name: 'add_test_case',
      description:
        'Adds a test case to a work item: what to test, and what should happen.',
      input: z.object({
        text: z.string().describe('What it tests.'),
        expected: z.string().describe('What should happen.'),
        item: number.optional().describe(WHICH),
      }),
      run: async ({item, ...input}) => {
        const which = item ?? (await own());
        if (which === null) return 'Give the work item by number.';
        const added = await textServices.testCaseService.addTestCase(
          taskId,
          which,
          input,
        );
        return `Added T${added.number} to W${which}.`;
      },
    }),
    defineTool({
      name: 'set_test_result',
      description:
        "Marks one of a work item's test cases passed or failed, from what you saw when you checked it, with a note if there is something to say.",
      input: z.object({
        number: number.describe('The test case, by number.'),
        status: z.enum(['passed', 'failed']),
        note: z.string().optional(),
        item: number.optional().describe(WHICH),
      }),
      run: async ({number: n, status, note, item}) => {
        const which = item ?? (await own());
        if (which === null) return 'Give the work item by number.';
        await textServices.testCaseService.setTestResult(taskId, which, n, {
          status,
          note,
        });
      },
    }),
    defineTool({
      name: 'list_comments',
      description:
        "The person's comments on lines of your changes, numbered C1, C2 and so on: what each says, its file, and its lines as they were when it was written. Read them when the person says they left comments, or names one, like #C1.",
      input: z.object(commentsShape),
      run: ({all}) =>
        describeComments(textServices.codeCommentService, taskId, {all}),
    }),
    defineTool({
      name: 'finish_comment',
      description:
        "Marks one of the person's comments on your changes done, once you did what it asks or answered it. They read what you say under the comment.",
      input: z.object({
        number: number.describe('The comment, by number: 1 for C1.'),
        outcome: z.string().describe('What you did, or your answer, shortly.'),
      }),
      run: async ({number: n, outcome}) => {
        await textServices.codeCommentService.finishComment(taskId, n, outcome);
        return `C${n} is done.`;
      },
    }),
    defineTool({
      name: 'ask_question',
      description:
        'Asks the person something about the task that is theirs to decide, a yes you need before you go on too. Give options when there are clear choices, and say if several can be picked; they can still answer in their own words. Then end your turn: their answer is sent to you here once they answer.',
      input: z.object({
        ...askShape,
      }),
      run: async question => {
        const asked = await textServices.questionService.askQuestion(
          taskId,
          question,
          {sessionId, workItemId: sessionService.currentItem(sessionId)},
        );
        return `Asked Q${asked.number}. End your turn: the answer is sent to you here once the person answers.`;
      },
    }),
    defineTool({
      name: 'answer_question',
      description: ANSWER_FOR,
      input: z.object({number: questionNumber, ...answerShape}),
      run: async ({number, ...answer}) => {
        await recordAnswer(
          textServices.questionService,
          taskId,
          number,
          answer,
          sessionId,
        );
        return `Recorded the answer to Q${number}. Carry on with what waited for it.`;
      },
    }),
    defineTool({
      name: 'change_question',
      description:
        "Changes what an open question asks, or its options, as when talking it over made it a different one. What you don't give stays.",
      input: z.object({number: questionNumber, ...changeShape}),
      run: async ({number, ...edit}) => {
        await textServices.questionService.changeQuestion(taskId, number, edit);
      },
    }),
    defineTool({
      name: 'remove_question',
      description:
        'Removes a question you asked, as when talking settled that it needs no answer.',
      input: z.object({number: questionNumber}),
      run: async ({number}) => {
        await textServices.questionService.removeQuestion(
          taskId,
          number,
          sessionId,
        );
      },
    }),
    defineTool({
      name: 'pause',
      description:
        'Pauses your work on the task, once your turn ends. Only when the person tells you to stop, wait or hold off: nothing sets you going again until they say. Then end your turn.',
      input: z.object({
        reason: z
          .string()
          .optional()
          .describe('What you wait for, in a few words, like "the API key".'),
      }),
      run: async ({reason}) => {
        await boardService.pauseSelf(sessionId, reason);
        return 'Paused once your turn ends. End it now, with a short reply.';
      },
    }),
    defineTool({
      name: 'resume',
      description:
        "Takes your pause away. Only when you are paused and the person tells you to go on: then carry on with the work in this turn. A question of theirs isn't telling you to.",
      input: z.object({}),
      run: async () => {
        const was = await boardService.resumeSelf(sessionId);
        if (was === null) return "You aren't paused.";
        return was === ''
          ? 'Carry on.'
          : `Carry on. Before you were paused, you were told:\n${was}`;
      },
    }),
    defineTool({
      name: 'request_changes',
      description:
        "Asks for changes to what was done on the task, without making them. A change to a work item has it done again, told what to change; one that belongs to none is a new work item. It doesn't move the task.",
      input: z.object({
        text: z.string().describe('What to change, and why.'),
        number: number
          .optional()
          .describe('The work item it is about. Without it, a new one.'),
      }),
      run: async ({text, number: n}) => {
        await boardService.requestChanges(
          taskId,
          n === undefined ? {text} : {items: [{number: n, text}]},
          sessionId,
        );
        return n === undefined
          ? 'Added as a new work item.'
          : `W${n} is to be done again.`;
      },
    }),
    defineTool({
      name: 'move_task',
      description:
        "Moves your task to another column of the board, once your turn ends. Only when the person told you to, or your instructions or the project's rules say so: the workflow moves it otherwise. Moving it to a done column is only for the person, or a rule, to say.",
      input: z.object({
        to: z.string().describe("The column's name."),
        told_by_person: z
          .boolean()
          .optional()
          .describe(
            'The person told you to in the comment or answer this turn is about.',
          ),
        rule: z
          .string()
          .optional()
          .describe(
            "The key of the project's rule that lets you, like rule.agents-finish.",
          ),
      }),
      run: async ({to, told_by_person, rule}) => {
        const {message} = await boardService.moveForAgent(sessionId, to, {
          toldByPerson: told_by_person,
          rule,
        });
        return message;
      },
    }),
    defineTool({
      name: 'get_work_item_events',
      description:
        "What one of the task's work items has been through, whole and in order across every session that worked on it: what its agents were told and said, and the tools they used. Events are numbered from 1; give from and to for a part, both included. With neither you get the last 50, and with one, 50 from it.",
      input: z.object({
        number: number.describe('The work item, by number.'),
        from: number.optional().describe('The first event, by number.'),
        to: number.optional().describe('The last event, by number.'),
      }),
      run: ({number: n, from, to}) =>
        agentSessionService.getWorkItemEvents(taskId, n, {from, to}),
    }),
  ];
}
