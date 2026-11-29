// What moving work items along their board refuses to do, one class per reason.

/** Only the person follows a manual transition; the others follow themselves. */
export class NotManualTransitionError extends Error {
  override readonly name = 'NotManualTransitionError';

  constructor(readonly transition: string) {
    super(
      `"${transition}" isn't a manual transition: it is followed when its time comes.`,
    );
  }
}

/** The work item isn't in the column the transition leaves from. */
export class NotInColumnError extends Error {
  override readonly name = 'NotInColumnError';

  constructor(
    readonly number: number,
    readonly transition: string,
  ) {
    super(`W${number} isn't in the column "${transition}" leaves from.`);
  }
}

/** The transition has a form, and it wasn't filled in. */
export class FormRequiredError extends Error {
  override readonly name = 'FormRequiredError';

  constructor(readonly label: string) {
    super(`Fill in "${label}" first.`);
  }
}

/**
 * No transition the person can take leads from the work item's column to
 * the one asked for. It says where the work item can go instead.
 */
export class NoMoveThereError extends Error {
  override readonly name = 'NoMoveThereError';

  constructor(
    readonly number: number,
    /** The column it is in, or `null` for none. */
    readonly from: string | null,
    readonly to: string,
    /** Where it can go, like `"Done" (Approve)`. */
    readonly moves: string[],
  ) {
    super(
      from === null
        ? `W${number} is in no column, so it can't be moved.`
        : moves.length === 0
          ? `W${number} can't go to "${to}" from "${from}": nothing leads out of "${from}" that the person can take.`
          : `W${number} can't go to "${to}" from "${from}". From there it can go to: ${moves.join(', ')}.`,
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

/** The session is the project's own, not a work item's. */
export class NotAWorkItemSessionError extends Error {
  override readonly name = 'NotAWorkItemSessionError';

  constructor(readonly sessionId: string) {
    super(`The session "${sessionId}" isn't a work item's.`);
  }
}

/** No agent has worked on the work item yet, so there is no one to tell. */
export class NoWorkItemSessionError extends Error {
  override readonly name = 'NoWorkItemSessionError';

  constructor(readonly number: number) {
    super(`No agent has worked on W${number} yet.`);
  }
}

/** An agent messaging the work item it works on itself. */
export class OwnWorkItemError extends Error {
  override readonly name = 'OwnWorkItemError';

  constructor(readonly number: number) {
    super(`W${number} is your own work item.`);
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
