// What WorkItemService refuses to do, one class per reason.

/** The task has no work item with that number. */
export class WorkItemNotFoundError extends Error {
  override readonly name = 'WorkItemNotFoundError';

  constructor(readonly number: number) {
    super(`The task has no work item W${number}.`);
  }
}

/** The title is empty, or only spaces. */
export class BlankWorkItemTitleError extends Error {
  override readonly name = 'BlankWorkItemTitleError';

  constructor() {
    super('A work item needs a title.');
  }
}

/** An agent is doing the work item now, so it can't go. */
export class WorkItemActiveError extends Error {
  override readonly name = 'WorkItemActiveError';

  constructor(readonly number: number) {
    super(
      `W${number} is being done now. Move the task out of its column first, which stops it.`,
    );
  }
}
