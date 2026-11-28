// What TaskService refuses to do, one class per reason.

/** No task has that id, or it isn't in the project asked about. */
export class TaskNotFoundError extends Error {
  override readonly name = 'TaskNotFoundError';

  constructor(readonly id: string) {
    super(`There is no task "${id}".`);
  }
}

/** The title is empty, or only spaces. */
export class BlankTaskTitleError extends Error {
  override readonly name = 'BlankTaskTitleError';

  constructor() {
    super('A task needs a title.');
  }
}
