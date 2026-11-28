import type {
  QuestionOption,
  QuestionRecord,
  QuestionRepository,
  TaskRepository,
} from '@tukod/infra-db';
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
 * A task's questions: what is still to be decided, numbered Q1, Q2, … The
 * agent asks them; the person answers.
 */
export class QuestionService {
  private readonly taskRepository: TaskRepository;
  private readonly questionRepository: QuestionRepository;

  constructor({taskRepository, questionRepository}: QuestionServiceDeps) {
    this.taskRepository = taskRepository;
    this.questionRepository = questionRepository;
  }

  /** By number. */
  listQuestions(taskId: string): Promise<QuestionRecord[]> {
    return this.questionRepository.listQuestionsByTask(taskId);
  }

  async askQuestion(
    taskId: string,
    input: QuestionInput,
  ): Promise<QuestionRecord> {
    const text = input.text.trim();
    if (text === '') throw new BlankQuestionError();
    const options = (input.options ?? []).map(optionOf);
    if ((await this.taskRepository.getTask(taskId)) === null) {
      throw new TaskNotFoundError(taskId);
    }
    return this.questionRepository.createQuestion({
      taskId,
      text,
      options,
      multiple: input.multiple ?? false,
    });
  }

  /** Saves the answer, replacing any before it. */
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
    return {...question, ...changes, updatedAt: changes.answeredAt};
  }

  /** Also takes it off the work items that waited on it. */
  async removeQuestion(taskId: string, number: number): Promise<void> {
    const question = await this.question(taskId, number);
    await this.questionRepository.deleteQuestion(question.id);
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
