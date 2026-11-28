// What WorkflowService refuses to do, one class per reason.

/** No saved workflow, or no board, has that id. */
export class WorkflowNotFoundError extends Error {
  override readonly name = 'WorkflowNotFoundError';

  constructor(readonly id: string) {
    super(`There is no workflow "${id}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankWorkflowNameError extends Error {
  override readonly name = 'BlankWorkflowNameError';

  constructor() {
    super('A workflow needs a name.');
  }
}

/** The task has no board: no workflow was saved when it was made. */
export class NoBoardError extends Error {
  override readonly name = 'NoBoardError';

  constructor(readonly taskId: string) {
    super("The task has no board, so it can't be saved as a workflow.");
  }
}

/** No column has that id, or it is in another workflow. */
export class ColumnNotFoundError extends Error {
  override readonly name = 'ColumnNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no column "${id}".`);
  }
}

/** The name is empty, or only spaces. */
export class BlankColumnNameError extends Error {
  override readonly name = 'BlankColumnNameError';

  constructor() {
    super('A column needs a name.');
  }
}

/** Work items are in the column, so it can't go. */
export class ColumnInUseError extends Error {
  override readonly name = 'ColumnInUseError';

  constructor(readonly id: string) {
    super('Work items are in that column. Move them out before removing it.');
  }
}

/** No transition has that id, or it is in another workflow. */
export class TransitionNotFoundError extends Error {
  override readonly name = 'TransitionNotFoundError';

  constructor(readonly id: string) {
    super(`The workflow has no transition "${id}".`);
  }
}

/** A transition goes from one column to another, not back into the same one. */
export class SameColumnTransitionError extends Error {
  override readonly name = 'SameColumnTransitionError';

  constructor() {
    super("A transition can't lead back into the column it leaves.");
  }
}

/** The columns already have a transition going that way. */
export class TransitionExistsError extends Error {
  override readonly name = 'TransitionExistsError';

  constructor(
    readonly from: string,
    readonly to: string,
  ) {
    super(`There is already a transition from "${from}" to "${to}".`);
  }
}
