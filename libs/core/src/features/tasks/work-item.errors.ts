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
