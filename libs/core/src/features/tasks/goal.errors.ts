// What GoalService refuses to do, one class per reason.

/** The task has no goal with that number. */
export class GoalNotFoundError extends Error {
  override readonly name = 'GoalNotFoundError';

  constructor(readonly number: number) {
    super(`The task has no goal G${number}.`);
  }
}

/** The goal is empty, or only spaces. */
export class BlankGoalError extends Error {
  override readonly name = 'BlankGoalError';

  constructor() {
    super('A goal needs its text.');
  }
}
