import type {
  QuestionOption,
  QuestionRecord,
  QuestionRepository,
  TaskRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import type {SendOptions} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import {
  BlankAnswerError,
  BlankOptionLabelError,
  BlankQuestionError,
  InvalidOptionError,
  OneOptionOnlyError,
  QuestionNotFoundError,
} from './question.errors';
import {TaskNotFoundError} from './task.errors';

export interface QuestionServiceDeps {
  taskRepository: TaskRepository;
  questionRepository: QuestionRepository;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  graphRunner: GraphRunner;
  boardEvents: BoardEvents;
}

/** The agent that asked a question: its session, and the work item it was doing, if any. */
export interface Asker {
  sessionId: string;
  workItemId: string | null;
}

export interface QuestionInput {
  text: string;
  /** Choices to pick from. Without them, the answer is typed. */
  options?: Array<{label: string; description?: string | null}>;
  /** Whether several options can be picked at once. Defaults to one. */
  multiple?: boolean;
}

/**
 * Options picked, counting from 0, the person's own words, or both. A
 * question that takes one option takes at most one.
 */
export interface Answer {
  options?: number[];
  text?: string;
}

/**
 * A task's questions: what is still to be decided, numbered Q1, Q2, … An
 * agent asks them, or the person adds them; the person answers. A question
 * an agent asked is in its session's log, linked to the work item it was
 * doing, and the answer goes back to that agent, to go on with.
 */
export class QuestionService {
  private readonly taskRepository: TaskRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly graphRunner: GraphRunner;
  private readonly boardEvents: BoardEvents;

  constructor({
    taskRepository,
    questionRepository,
    workItemRepository,
    sessionService,
    graphRunner,
    boardEvents,
  }: QuestionServiceDeps) {
    this.taskRepository = taskRepository;
    this.questionRepository = questionRepository;
    this.workItemRepository = workItemRepository;
    this.sessionService = sessionService;
    this.graphRunner = graphRunner;
    this.boardEvents = boardEvents;
  }

  /** By number. */
  listQuestions(taskId: string): Promise<QuestionRecord[]> {
    return this.questionRepository.listQuestionsByTask(taskId);
  }

  /** The questions the work item's agent asked, by number. */
  listWorkItemQuestions(workItemId: string): Promise<QuestionRecord[]> {
    return this.questionRepository.listQuestionsByWorkItem(workItemId);
  }

  /**
   * Adds the question to the task. Asked by an agent, it is linked to the
   * work item it was doing, if any, and logged in its session, with what its
   * turn was for.
   */
  async askQuestion(
    taskId: string,
    input: QuestionInput,
    asker?: Asker,
  ): Promise<QuestionRecord> {
    const text = input.text.trim();
    if (text === '') throw new BlankQuestionError();
    const options = (input.options ?? []).map(optionOf);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    const question = await this.questionRepository.createQuestion({
      taskId,
      text,
      options,
      multiple: input.multiple ?? false,
      workItemId: asker?.workItemId ?? null,
      sessionId: asker?.sessionId ?? null,
    });
    this.boardEvents.changed(taskId);
    if (asker) {
      const cause = this.sessionService.currentCause(asker.sessionId);
      await this.sessionService.log(
        asker.sessionId,
        'question_asked',
        {
          number: question.number,
          text,
          options,
          multiple: question.multiple,
          event: cause?.event ?? null,
        },
        asker.workItemId,
      );
      const session = await this.sessionService.getSession(asker.sessionId);
      if (session.taskId !== null) {
        void this.graphRunner
          .fire(session.taskId, 'question_asked', {
            agentId: session.agentId,
            values: {question: text},
          })
          .catch(() => {});
      }
    }
    return question;
  }

  /**
   * Saves the answer, replacing any before it. An agent's question has its
   * answer logged in that agent's session, and sent to it to go on with. If
   * the work item it asked about was stopped since, the answer waits in the
   * plan for when it is done again.
   */
  async answerQuestion(
    taskId: string,
    number: number,
    answer: Answer,
  ): Promise<QuestionRecord> {
    const question = await this.question(taskId, number);
    const chosenOptions = [...new Set(answer.options ?? [])].sort(
      (a, b) => a - b,
    );
    for (const at of chosenOptions) {
      if (!question.options[at]) throw new InvalidOptionError(number, at);
    }
    if (chosenOptions.length > 1 && !question.multiple) {
      throw new OneOptionOnlyError(number);
    }
    const customAnswer = answer.text?.trim() || null;
    if (chosenOptions.length === 0 && customAnswer === null) {
      throw new BlankAnswerError();
    }
    const changes = {chosenOptions, customAnswer, answeredAt: new Date()};
    await this.questionRepository.updateQuestion(question.id, changes);
    const answered = {...question, ...changes, updatedAt: changes.answeredAt};
    this.boardEvents.changed(taskId);
    await this.graphRunner.personActed(taskId);
    if (question.sessionId !== null) {
      const said = answerText(answered) ?? '';
      await this.sessionService.log(
        question.sessionId,
        'question_answered',
        {number, answer: said},
        question.workItemId,
      );
      await this.tellAsker(
        question,
        `The person answered Q${number}, "${question.text}": ${said}`,
      );
    }
    await this.graphRunner.questionsSettled(taskId);
    return answered;
  }

  /**
   * Removes the question. An agent waiting on its answer is paused, and told
   * there is none once the person says to go on; one still at work is told at
   * once. One that removes its own just goes on.
   */
  async removeQuestion(
    taskId: string,
    number: number,
    bySessionId?: string,
  ): Promise<void> {
    const question = await this.question(taskId, number);
    await this.questionRepository.deleteQuestion(question.id);
    this.boardEvents.changed(taskId);
    if (question.answeredAt === null && question.sessionId !== bySessionId) {
      await this.tellAsker(
        question,
        `The person took back Q${number}, "${question.text}", without an answer. Go on as you think best.`,
        {pause: true},
      );
    }
    await this.graphRunner.questionsSettled(taskId);
  }

  /**
   * Sends the agent that asked what came of it, as part of what it was
   * doing: not if the work item it was about was stopped since, to be done
   * again. With `pause`, one that isn't at work is paused instead, to be told
   * once it goes on.
   */
  private async tellAsker(
    {sessionId, workItemId, number}: QuestionRecord,
    text: string,
    {pause = false}: {pause?: boolean} = {},
  ): Promise<void> {
    if (sessionId === null) return;
    const item =
      workItemId === null
        ? null
        : await this.workItemRepository.getWorkItem(workItemId);
    if (item?.status === 'todo') return;
    const session = await this.sessionService.getSession(sessionId);
    const options: SendOptions = {
      workItemId: item?.status === 'active' ? item.id : null,
    };
    if (session.taskId !== null) {
      const events = await this.sessionService.listEvents(sessionId);
      const asked = events.findLast(
        ({type, data}) =>
          type === 'question_asked' &&
          (data as {number?: unknown}).number === number,
      );
      const event = (asked?.data as {event?: unknown} | undefined)?.event;
      const of = typeof event === 'string' ? event : null;
      options.cause = {event: of, byPerson: true};
      if (session.agentId !== null) {
        if (pause && session.status === 'idle') {
          await this.graphRunner.unanswered(session.taskId, session.agentId, {
            text,
            event: of,
          });
          return;
        }
        await this.graphRunner.answered(session.taskId, session.agentId);
      }
    }
    // How the turn goes is in the session's log.
    this.sessionService.send(sessionId, text, options).catch(() => {});
  }

  private async question(
    taskId: string,
    number: number,
  ): Promise<QuestionRecord> {
    const question = await this.questionRepository.getQuestionByNumber(
      taskId,
      number,
    );
    if (question === null) throw new QuestionNotFoundError(number);
    return question;
  }
}

/**
 * A question's answer in words: the labels of the options picked, then the
 * person's own words. `null` until it is answered.
 */
export function answerText(question: QuestionRecord): string | null {
  if (question.answeredAt === null) return null;
  const labels = question.chosenOptions.flatMap(
    at => question.options[at]?.label ?? [],
  );
  return [
    ...labels,
    ...(question.customAnswer ? [question.customAnswer] : []),
  ].join(', ');
}

function optionOf(option: {
  label: string;
  description?: string | null;
}): QuestionOption {
  const label = option.label.trim();
  if (label === '') throw new BlankOptionLabelError();
  const description = option.description?.trim();
  return {label, description: description ? description : null};
}
