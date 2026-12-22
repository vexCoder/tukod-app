// What working a project's board refuses to do, one class per reason.

/** The board has no column by the name asked for. It names the ones it has. */
export class UnknownColumnError extends Error {
  override readonly name = 'UnknownColumnError';

  constructor(
    readonly column: string,
    /** The board's columns, by name. */
    readonly columns: string[],
  ) {
    super(
      `The board has no column "${column}". Its columns are: ${columns.join(', ')}.`,
    );
  }
}

/** The comment is empty, or only spaces. */
export class BlankCommentError extends Error {
  override readonly name = 'BlankCommentError';

  constructor() {
    super('A comment needs something to say.');
  }
}

/** Changes were asked for without saying which. */
export class BlankRequestError extends Error {
  override readonly name = 'BlankRequestError';

  constructor() {
    super('Say what to change.');
  }
}

/** The task is approved or cancelled, so no work on it can be asked for. */
export class TaskClosedError extends Error {
  override readonly name = 'TaskClosedError';

  constructor(
    readonly key: string,
    readonly reason: string,
  ) {
    super(`${key} can't be changed. ${reason}`);
  }
}

/** The session is a project's chat, or a task's story: no named agent's. */
export class NotAnAgentSessionError extends Error {
  override readonly name = 'NotAnAgentSessionError';

  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" isn't a named agent's.`);
  }
}

/** An agent named no work item, and its turn is about none. */
export class WhichWorkItemError extends Error {
  override readonly name = 'WhichWorkItemError';

  constructor() {
    super(
      "Say which work item, by number: this turn is about none of the task's work items.",
    );
  }
}

/** The project's agents are working, so its workflow can't be swapped. */
export class ProjectBusyError extends Error {
  override readonly name = 'ProjectBusyError';

  constructor(
    /** The tasks being worked on, by key. */
    readonly tasks: string[],
  ) {
    super(
      `The project can't change its workflow while agents work on ${tasks.join(', ')}. Stop them first.`,
    );
  }
}
