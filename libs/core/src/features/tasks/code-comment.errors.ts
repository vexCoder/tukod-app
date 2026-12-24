// What CodeCommentService refuses to do, one class per reason.

/** The task has no code comment with that number. */
export class CodeCommentNotFoundError extends Error {
  override readonly name = 'CodeCommentNotFoundError';

  constructor(readonly number: number) {
    super(`The task has no comment C${number}.`);
  }
}

/** It says nothing, or only spaces. */
export class BlankCodeCommentError extends Error {
  override readonly name = 'BlankCodeCommentError';

  constructor() {
    super('A comment needs something to say.');
  }
}
