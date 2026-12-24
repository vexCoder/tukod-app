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

/** A task was to be done before itself. */
export class NeedsItselfError extends Error {
  override readonly name = 'NeedsItselfError';

  constructor() {
    super("A task can't need itself.");
  }
}

/** Two tasks would wait for each other, and neither could start. */
export class WaitsForItError extends Error {
  override readonly name = 'WaitsForItError';

  constructor(readonly key: string) {
    super(`${key} waits for this task already, so this one can't wait for it.`);
  }
}

/** A row of its scope doesn't say where it is, or what changes there. */
export class IncompleteScopeRowError extends Error {
  override readonly name = 'IncompleteScopeRowError';

  constructor() {
    super('Each row of the scope needs its scope, its module and its changes.');
  }
}

/**
 * The project's base branch isn't there to make a task's worktree from. A
 * new repo has none until its first commit.
 */
export class NoBaseBranchError extends Error {
  override readonly name = 'NoBaseBranchError';

  constructor(readonly branch: string) {
    super(
      `There is no branch "${branch}" to make the task's worktree from. A new repo has none until its first commit.`,
    );
  }
}

/** The task's folder was removed when it was archived. */
export class NoWorktreeError extends Error {
  override readonly name = 'NoWorktreeError';

  constructor(readonly key: string) {
    super(`${key} has no folder anymore: the task was archived.`);
  }
}
