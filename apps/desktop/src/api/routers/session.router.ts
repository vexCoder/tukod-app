import type {RunningSession, SessionUpdate} from '@tukod/core';
import {z} from 'zod';
import {autoCompact, files, images} from '../trpc/inputs';
import {listen} from '../trpc/listen';
import {procedure, router} from '../trpc/procedure';

const bySession = z.object({sessionId: z.string()});
/** A message that waits for the session's turn to end. */
const queuedMessage = bySession.extend({messageId: z.string()});

/** What the UI can ask of sessions with an agent. Each one hands off to SessionService. */
export const sessionRouter = router({
  /**
   * The project's latest chat, made the first time one is asked for, with
   * what it is doing now. A `null` project is the chats with no project.
   */
  getProjectSession: procedure
    .input(z.object({projectId: z.string().nullable()}))
    .query(({ctx, input}) =>
      ctx.sessionService.getProjectSession(input.projectId),
    ),
  /** The project's chats, or with `null` those with no project, oldest first, with what each is doing now. */
  listProjectSessions: procedure
    .input(z.object({projectId: z.string().nullable()}))
    .query(({ctx, input}) =>
      ctx.sessionService.listProjectSessions(input.projectId),
    ),
  /** A new chat in the project, or with `null` in none, on the coding agent given or Claude Code. */
  createProjectSession: procedure
    .input(
      z.object({
        projectId: z.string().nullable(),
        agent: z.string().optional(),
      }),
    )
    .mutation(({ctx, input: {projectId, ...options}}) =>
      ctx.sessionService.createProjectSession(projectId, options),
    ),
  /**
   * Changes a chat's coding agent (only before its first message), mode,
   * model, effort or auto-compact (taken when its conversation starts).
   * `null` leaves one to its coding agent's default.
   */
  updateChat: procedure
    .input(
      z.object({
        sessionId: z.string(),
        agent: z.string().optional(),
        mode: z.string().nullable().optional(),
        model: z.string().nullable().optional(),
        effort: z.string().nullable().optional(),
        autoCompact: autoCompact.optional(),
      }),
    )
    .mutation(({ctx, input: {sessionId, ...changes}}) =>
      ctx.sessionService.updateChat(sessionId, changes),
    ),
  /**
   * Resolves when the prompt's turn ends. While the agent is on a turn,
   * `queue` waits for it and `interrupt` stops it and goes next. `view` is
   * where the person is in the app as they send it, like "TUK-3's board":
   * the agent is told before the text when it changed. `id` is the
   * sender's own, which the queue and then the log keep. While questions a
   * chat asked wait, it is told which: `question` is the one in front of the
   * person. One queued before the chat asked waits until they are answered or
   * skipped.
   */
  sendMessage: procedure
    .input(
      z.object({
        sessionId: z.string(),
        text: z.string(),
        whenBusy: z.enum(['queue', 'interrupt']).optional(),
        view: z.string().optional(),
        images,
        files,
        id: z.string().optional(),
        question: z
          .object({taskId: z.string(), number: z.number().int().min(1)})
          .optional(),
      }),
    )
    .mutation(
      async ({ctx, input: {sessionId, text, question, files, ...options}}) =>
        ctx.sessionService.send(sessionId, text, {
          ...options,
          // One with none isn't kept waiting: messages go in the order sent.
          ...(files && {
            files: await ctx.sentFileService.findFiles(sessionId, files),
          }),
          note: () => ctx.questionService.messageNote(sessionId, question),
          waits: sentAt => ctx.questionService.asksSince(sessionId, sentAt),
        }),
    ),
  /**
   * Deletes one of the project's chats with its messages, stopping its turn
   * first. What it changed in the repo stays.
   */
  removeSession: procedure
    .input(bySession)
    .mutation(({ctx, input}) =>
      ctx.sessionService.removeProjectSession(input.sessionId),
    ),
  /** Stops the agent's turn, and drops what was queued after it. */
  stopSession: procedure
    .input(bySession)
    .mutation(({ctx, input}) => ctx.sessionService.stop(input.sessionId)),
  /** Stops the agent's turn, and sends it the queued message with this id next. */
  sendQueuedNow: procedure
    .input(queuedMessage)
    .mutation(({ctx, input}) =>
      ctx.sessionService.sendQueuedNow(input.sessionId, input.messageId),
    ),
  /** Drops the queued message with this id: the agent never gets it. */
  removeQueued: procedure
    .input(queuedMessage)
    .mutation(({ctx, input}) =>
      ctx.sessionService.removeQueued(input.sessionId, input.messageId),
    ),
  /** Stops every session's turn, and drops everything queued. */
  stopAllSessions: procedure.mutation(({ctx}) => ctx.sessionService.stopAll()),
  /** Every project's sessions that work or wait on their person, newest first. */
  listRunning: procedure.query(({ctx}) =>
    ctx.runningSessionService.listRunning(),
  ),
  /** The running sessions now, then again after each change. */
  watchRunning: procedure.subscription(async function* ({ctx, signal}) {
    yield* listen<RunningSession[]>(
      listener => ctx.runningSessionService.watchRunning(listener),
      signal ?? new AbortController().signal,
    );
  }),
  /**
   * What fills the session's context window, row by row, read from its
   * agent now: once its turn and the prompts before it are done, without
   * showing it as working. The log keeps it as a `context` event. `null`
   * from an agent that can't say.
   */
  readContext: procedure
    .input(bySession)
    .mutation(({ctx, input}) =>
      ctx.sessionService.readContext(input.sessionId),
    ),
  /** The context window as it was last read, and when; `null` if it never was. */
  lastContext: procedure
    .input(bySession)
    .query(({ctx, input}) => ctx.sessionService.lastContext(input.sessionId)),
  /** Answers the permission question the session's turn is waiting on. */
  answerPermission: procedure
    .input(
      z.object({
        sessionId: z.string(),
        toolCallId: z.string(),
        decision: z.enum(['allow', 'reject']),
      }),
    )
    .mutation(({ctx, input}) =>
      ctx.sessionService.answerPermission(
        input.sessionId,
        input.toolCallId,
        input.decision,
      ),
    ),
  /**
   * The session's status, its saved events after `after` (all of them
   * without it), the text streaming in so far, then everything new as it
   * happens.
   */
  watchEvents: procedure
    .input(
      z.object({
        sessionId: z.string(),
        after: z.number().int().min(0).optional(),
      }),
    )
    .subscription(async function* ({ctx, input, signal}) {
      yield* listen<SessionUpdate>(
        listener =>
          ctx.sessionService.watch(input.sessionId, listener, input.after),
        signal ?? new AbortController().signal,
      );
    }),
});
