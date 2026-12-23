// What QuestionService refuses to do, one class per reason.

/** The task has no question with that number. */
export class QuestionNotFoundError extends Error {
  override readonly name = 'QuestionNotFoundError';

  constructor(readonly number: number) {
    super(`The task has no question Q${number}.`);
  }
}

/** The question is empty, or only spaces. */
export class BlankQuestionError extends Error {
  override readonly name = 'BlankQuestionError';

  constructor() {
    super('A question needs its text.');
  }
}

/** The question is answered, so what it asks can't change anymore. */
export class QuestionAnsweredError extends Error {
  override readonly name = 'QuestionAnsweredError';

  constructor(readonly number: number) {
    super(`Q${number} is answered already. Ask a new one instead.`);
  }
}

/** An answer names an option the question doesn't have. */
export class UnknownOptionError extends Error {
  override readonly name = 'UnknownOptionError';

  constructor(
    readonly number: number,
    readonly label: string,
  ) {
    super(`Q${number} has no option "${label}".`);
  }
}

/** One of the options has an empty label. */
export class BlankOptionLabelError extends Error {
  override readonly name = 'BlankOptionLabelError';

  constructor() {
    super('Every option needs a label.');
  }
}

/** The answer picks an option the question doesn't have. */
export class InvalidOptionError extends Error {
  override readonly name = 'InvalidOptionError';

  constructor(
    readonly number: number,
    readonly option: number,
  ) {
    super(`Q${number} has no option ${option + 1}.`);
  }
}

/** The answer picks several options, but the question takes one. */
export class OneOptionOnlyError extends Error {
  override readonly name = 'OneOptionOnlyError';

  constructor(readonly number: number) {
    super(`Q${number} takes one option, not several.`);
  }
}

/** The answer is empty, or only spaces. */
export class BlankAnswerError extends Error {
  override readonly name = 'BlankAnswerError';

  constructor() {
    super('An answer needs at least one of the options, or its own words.');
  }
}
