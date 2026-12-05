// What AppSettingsService refuses to do, one class per reason.

/** The folder picked for tasks' folders is one of the projects', or inside one. */
export class WorktreeRootInProjectError extends Error {
  override readonly name = 'WorktreeRootInProjectError';

  constructor(readonly path: string) {
    super('Pick a folder outside your projects.');
  }
}

/** tukod can't make or write files in the folder picked for tasks' folders. */
export class WorktreeRootNotWritableError extends Error {
  override readonly name = 'WorktreeRootNotWritableError';

  constructor(readonly path: string) {
    super("tukod can't write to that folder.");
  }
}
