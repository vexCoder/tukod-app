// What MilestoneService refuses to do, one class per reason.

/** The task has no milestone with that number. */
export class MilestoneNotFoundError extends Error {
  override readonly name = 'MilestoneNotFoundError';

  constructor(readonly number: number) {
    super(`The task has no milestone M${number}.`);
  }
}

/** The title is empty, or only spaces. */
export class BlankMilestoneTitleError extends Error {
  override readonly name = 'BlankMilestoneTitleError';

  constructor() {
    super('A milestone needs a title.');
  }
}
