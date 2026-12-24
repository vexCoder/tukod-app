import type {
  ProjectRepository,
  QuestionOption,
  QuestionRecord,
  QuestionRepository,
  TaskRepository,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {BoardEvents} from '../boards/board-events';
import type {GraphRunner} from '../boards/graph-runner';
import type {Locks} from '../boards/locks';
import type {SendOptions, SentAnswer} from '../sessions/live-session';
import type {SessionService} from '../sessions/session.service';
import {
  BlankAnswerError,
  BlankOptionLabelError,
  BlankQuestionError,
  InvalidOptionError,
  OneOptionOnlyError,
  QuestionAnsweredError,
  QuestionNotFoundError,
} from './question.errors';
import {TaskNotFoundError} from './task.errors';

export interface QuestionServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  questionRepository: QuestionRepository;
  workItemRepository: WorkItemRepository;
  sessionService: SessionService;
  graphRunner: GraphRunner;
  boardEvents: BoardEvents;
  locks: Locks;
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

export interface AnswerOptions {
  /**
   * Given in the chat that asked: it hears its answers together, in one
   * message, once each of its questions is answered or skipped. Otherwise
   * each answer is sent to its agent at once.
   */
  together?: boolean;
  /** The session whose agent records what the person told it. */
  bySessionId?: string;
}

/** A question as the chat that asked it shows it. */
export interface ChatQuestion extends QuestionRecord {
  /** The task it is on, like TUK-12. */
  taskKey: string;
}

/**
 * A task's questions: what is still to be decided, numbered Q1, Q2, … An
 * agent asks them, or the person adds them; the person answers. A question
 * an agent asked is in its session's log, linked to the work item it was
 * doing, and the answer goes back to that agent, to go on with. What each
 * was told last is kept, so a changed answer is told as one.
 */
export class QuestionService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly sessionService: SessionService;
  private readonly graphRunner: GraphRunner;
  private readonly boardEvents: BoardEvents;
  private readonly locks: Locks;

  constructor({
    projectRepository,
    taskRepository,
    questionRepository,
    workItemRepository,
    sessionService,
    graphRunner,
    boardEvents,
    locks,
  }: QuestionServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.questionRepository = questionRepository;
    this.workItemRepository = workItemRepository;
    this.sessionService = sessionService;
    this.graphRunner = graphRunner;
    this.boardEvents = boardEvents;
    this.locks = locks;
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
   * What a chat asked that is still the person's to see there, in the order
   * it asked: what is open, a skipped one too, and what they picked that it
   * hasn't heard yet. Each with the key of its task.
   */
  async listChatQuestions(sessionId: string): Promise<ChatQuestion[]> {
    return (await this.askedByChat(sessionId)).flatMap(({question, key}) =>
      question.answeredAt === null || isNews(question)
        ? [{...question, taskKey: key}]
        : [],
    );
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
          taskId,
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
   * answer logged in that agent's session, and sent to it to go on with,
   * unless it records the answer itself. If the work item it asked about was
   * stopped since, the answer waits in the plan for when it is done again.
   */
  async answerQuestion(
    taskId: string,
    number: number,
    answer: Answer,
    {together, bySessionId}: AnswerOptions = {},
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
    const changes = {
      chosenOptions,
      customAnswer,
      answeredAt: new Date(),
      skippedAt: null,
    };
    const answered = {...question, ...changes, updatedAt: changes.answeredAt};
    const said = answerText(answered) ?? '';
    // One that records it itself knows it already.
    const itself =
      bySessionId !== undefined && question.sessionId === bySessionId;
    if (itself) answered.toldAnswer = said;
    await this.questionRepository.updateQuestion(question.id, {
      ...changes,
      ...(itself && {toldAnswer: said}),
    });
    this.boardEvents.changed(taskId);
    if (bySessionId === undefined) await this.graphRunner.personActed(taskId);
    if (question.sessionId !== null) {
      await this.sessionService.log(
        question.sessionId,
        'question_answered',
        {taskId, number, answer: said},
        question.workItemId,
      );
      if (!itself && !together && said !== question.toldAnswer) {
        const news = sentAnswer(answered);
        const sent = await this.tellAsker(
          question,
          `The person ${sayAnswer(news, `Q${number}`)}`,
          {answers: [news], note: await this.stillOpen(taskId, number)},
        );
        if (sent) {
          answered.toldAnswer = said;
          await this.questionRepository.updateQuestion(question.id, {
            toldAnswer: said,
          });
        }
      }
      await this.settled(question.sessionId);
    }
    await this.graphRunner.questionsSettled(taskId);
    return answered;
  }

  /**
   * Leaves the question for later, in the chat that asked: it stays open on
   * the task, and that chat goes on without it. Nothing for one answered.
   */
  async skipQuestion(taskId: string, number: number): Promise<void> {
    const question = await this.question(taskId, number);
    if (question.answeredAt !== null) return;
    await this.questionRepository.updateQuestion(question.id, {
      skippedAt: new Date(),
    });
    this.boardEvents.changed(taskId);
    if (question.sessionId !== null) {
      await this.settled(question.sessionId);
    }
  }

  /**
   * Changes what an open question asks, as when talking it over settled it
   * differently. What isn't given stays. One that was skipped comes up again.
   */
  async changeQuestion(
    taskId: string,
    number: number,
    edit: Partial<QuestionInput>,
  ): Promise<void> {
    const text = edit.text?.trim();
    if (text === '') throw new BlankQuestionError();
    const options = edit.options?.map(optionOf);
    const question = await this.question(taskId, number);
    if (question.answeredAt !== null) throw new QuestionAnsweredError(number);
    await this.questionRepository.updateQuestion(question.id, {
      ...(text !== undefined && {text}),
      ...(options !== undefined && {options}),
      ...(edit.multiple !== undefined && {multiple: edit.multiple}),
      skippedAt: null,
      toldAnswer: null,
    });
    this.boardEvents.changed(taskId);
  }

  /**
   * What a chat is told with the person's message while questions it asked
   * wait for them: which one is in front of them, what they picked so far and
   * what is still open. None when it asked nothing that waits.
   */
  async messageNote(
    sessionId: string,
    shown?: {taskId: string; number: number},
  ): Promise<string | undefined> {
    const asked = await this.askedByChat(sessionId);
    const open = asked.filter(({question}) => question.answeredAt === null);
    const picked = asked.filter(({question}) => isNews(question));
    if (open.length === 0) return undefined;
    const name = namesFor([...open, ...picked]);
    const front = open.find(
      ({question}) =>
        question.taskId === shown?.taskId && question.number === shown.number,
    );
    const answered = picked.filter(({question}) => question.answeredAt);
    return [
      '(Questions you asked wait for the person.',
      ...(front
        ? [`In front of them now: ${name(front)}, "${front.question.text}".`]
        : []),
      ...(answered.length > 0
        ? [
            `Picked so far, still theirs to change: ${answered.map(one => `${name(one)}: ${answerText(one.question)}`).join('; ')}.`,
          ]
        : []),
      `Still open: ${open.map(name).join(', ')}.`,
      "This message isn't an answer unless it says so. If it is one, record it with answer_question.)",
    ].join(' ');
  }

  /**
   * Whether a chat still waits for the person to answer or skip what it
   * asked since `sentAt`: a message of theirs sent before that knew nothing
   * of the questions, so it waits until they are dealt with.
   */
  async asksSince(sessionId: string, sentAt: Date): Promise<boolean> {
    const asked = await this.askedByChat(sessionId);
    return asked.some(
      ({question}) => waits(question) && question.createdAt >= sentAt,
    );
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
    if (question.sessionId !== null) {
      await this.settled(question.sessionId);
    }
    await this.graphRunner.questionsSettled(taskId);
  }

  /** Tells the chat what came of its questions, then lets go what waited for that. */
  private async settled(sessionId: string): Promise<void> {
    await this.tellTogether(sessionId);
    this.sessionService.checkHeld(sessionId);
  }

  /**
   * Sends a chat every answer it hasn't heard, in one message, once none of
   * its questions waits: each is answered or skipped. One at work hears them
   * once its turn ends. Not for a task's agent.
   */
  private tellTogether(sessionId: string): Promise<void> {
    return this.locks.run(`answers:${sessionId}`, async () => {
      const asked = await this.askedByChat(sessionId);
      if (asked.some(({question}) => waits(question))) return;
      const news = asked.filter(({question}) => isNews(question));
      if (news.length === 0) return;
      for (const {question} of news) {
        await this.questionRepository.updateQuestion(question.id, {
          toldAnswer: heardAs(question),
        });
      }
      const answers = news.map(({question}) => sentAnswer(question));
      this.sessionService
        .send(sessionId, togetherText(news, answers), {answers})
        .catch(() => {});
      for (const taskId of new Set(answers.map(a => a.taskId))) {
        this.boardEvents.changed(taskId);
      }
    });
  }

  /**
   * What a chat asked, with the key of the task each is on, in the order it
   * asked. None of a task that is over, or for a task's own agent.
   */
  private async askedByChat(sessionId: string): Promise<Asked[]> {
    const session = await this.sessionService.getSession(sessionId);
    if (session.taskId !== null) return [];
    const questions =
      await this.questionRepository.listQuestionsBySession(sessionId);
    const keys = new Map<string, string>();
    for (const taskId of new Set(questions.map(q => q.taskId))) {
      const task = await this.taskRepository.getTask(taskId);
      if (task && task.archivedAt === null && task.cancelledAt === null) {
        const project = await this.projectRepository.getProject(task.projectId);
        keys.set(taskId, `${project?.key}-${task.number}`);
      }
    }
    return questions.flatMap(question => {
      const key = keys.get(question.taskId);
      return key === undefined ? [] : [{question, key}];
    });
  }

  /** What else on the task waits for an answer, for whoever hears this one. */
  private async stillOpen(
    taskId: string,
    number: number,
  ): Promise<string | undefined> {
    const open = (
      await this.questionRepository.listQuestionsByTask(taskId)
    ).filter(q => q.answeredAt === null && q.number !== number);
    if (open.length === 0) return undefined;
    return `Still open: ${open.map(q => `Q${q.number}`).join(', ')}. Do only what doesn't depend on ${open.length === 1 ? 'it' : 'them'}.`;
  }

  /**
   * Sends the agent that asked what came of it, as part of what it was
   * doing: not if the work item it was about was stopped since, to be done
   * again. With `pause`, one that isn't at work is paused instead, to be told
   * once it goes on. Gives whether it was sent.
   */
  private async tellAsker(
    {sessionId, workItemId, number}: QuestionRecord,
    text: string,
    {
      pause = false,
      answers,
      note,
    }: {pause?: boolean; answers?: SentAnswer[]; note?: string} = {},
  ): Promise<boolean> {
    if (sessionId === null) return false;
    const item =
      workItemId === null
        ? null
        : await this.workItemRepository.getWorkItem(workItemId);
    if (item?.status === 'todo') return false;
    const session = await this.sessionService.getSession(sessionId);
    const options: SendOptions = {
      workItemId: item?.status === 'active' ? item.id : null,
      ...(answers !== undefined && {answers}),
      ...(note !== undefined && {note}),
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
          return false;
        }
        await this.graphRunner.answered(session.taskId, session.agentId);
      }
    }
    // How the turn goes is in the session's log.
    this.sessionService.send(sessionId, text, options).catch(() => {});
    return true;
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

/** A question a chat asked, and the key of the task it is on. */
interface Asked {
  question: QuestionRecord;
  key: string;
}

/** It is still to be answered or skipped, in the chat that asked it. */
function waits({answeredAt, skippedAt}: QuestionRecord): boolean {
  return answeredAt === null && skippedAt === null;
}

/** What its asker is to hear of it, as `toldAnswer` keeps it. */
function heardAs(question: QuestionRecord): string | null {
  return answerText(question) ?? (question.skippedAt === null ? null : '');
}

/** Its asker hasn't heard what became of it. */
function isNews(question: QuestionRecord): boolean {
  const heard = heardAs(question);
  return heard !== null && heard !== question.toldAnswer;
}

function sentAnswer(question: QuestionRecord): SentAnswer {
  const {taskId, number, text, toldAnswer} = question;
  return {
    taskId,
    number,
    question: text,
    answer: answerText(question),
    ...(toldAnswer !== null && toldAnswer !== '' && {was: toldAnswer}),
  };
}

/** What became of one question, after "The person ". */
function sayAnswer({question, answer, was}: SentAnswer, name: string): string {
  if (answer === null) {
    return `skipped ${name}, "${question}", for now. It stays open on the task.`;
  }
  return was === undefined
    ? `answered ${name}, "${question}": ${answer}`
    : `changed their answer to ${name}, "${question}", from "${was}" to: ${answer}`;
}

/** How each is named: Q2, or with its task when they are on several. */
function namesFor(asked: Asked[]): (one: Asked) => string {
  const several = new Set(asked.map(({key}) => key)).size > 1;
  return ({question, key}) =>
    several ? `${key} Q${question.number}` : `Q${question.number}`;
}

/** One message with all of them: a line each, when there are several. */
function togetherText(asked: Asked[], answers: SentAnswer[]): string {
  const name = namesFor(asked);
  const said = answers.map((answer, at) =>
    sayAnswer(answer, name(asked[at] as Asked)),
  );
  const [only] = said;
  if (said.length === 1) return `The person ${only}`;
  return [
    `Your questions on ${[...new Set(asked.map(({key}) => key))].join(', ')}. The person:`,
    ...said.map(text => `- ${text}`),
  ].join('\n');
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
