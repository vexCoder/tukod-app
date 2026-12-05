// What working a task's board refuses to do, one class per reason.

/** The board has no column by the name asked for. It names the ones it has. */
export class NoMoveThereError extends Error {
  override readonly name = 'NoMoveThereError';

  constructor(
    readonly number: number,
    readonly to: string,
    /** The board's columns, by name. */
    readonly columns: string[],
  ) {
    super(
      `W${number} can't go to "${to}": the board has no such column. Its columns are: ${columns.join(', ')}.`,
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

/** The session is a project's chat, or a work item's story: no named agent's. */
export class NotAnAgentSessionError extends Error {
  override readonly name = 'NotAnAgentSessionError';

  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" isn't a named agent's.`);
  }
}

/** No agent has worked on the work item yet, so there is no one to tell. */
export class NoWorkItemSessionError extends Error {
  override readonly name = 'NoWorkItemSessionError';

  constructor(readonly number: number) {
    super(
      number === 0
        ? 'That agent keeps a session per work item, and none was given.'
        : `No agent has worked on W${number} yet.`,
    );
  }
}

/** An agent messaging the work item it works on itself. */
export class OwnWorkItemError extends Error {
  override readonly name = 'OwnWorkItemError';

  constructor(readonly number: number) {
    super(`W${number} is your own work item.`);
  }
}

/** The other work item waits on this one already: waiting on it too, neither could go on. */
export class WaitLoopError extends Error {
  override readonly name = 'WaitLoopError';

  constructor(readonly number: number) {
    super(
      `W${number} is waiting on you already: if you wait on it too, neither of you can go on.`,
    );
  }
}

/** The board has no column by that name. */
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

/** An agent of the whole task named no work item, and its turn is about none. */
export class WhichWorkItemError extends Error {
  override readonly name = 'WhichWorkItemError';

  constructor() {
    super(
      'Say which work item, by number: you work on the whole task, and this turn is about none of its work items.',
    );
  }
}
