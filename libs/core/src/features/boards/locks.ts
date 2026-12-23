/**
 * One piece of work at a time for each key, in the order they were asked
 * for: a work item's moves, or a repo's git commands. Nothing here is saved.
 */
export class Locks {
  private readonly tails = new Map<string, Promise<unknown>>();

  /** Runs `work` once everything asked for before it under `key` is over. */
  run<T>(key: string, work: () => Promise<T>): Promise<T> {
    const before = this.tails.get(key) ?? Promise.resolve();
    const result = before.then(work);
    const tail = result.then(
      () => {},
      () => {},
    );
    this.tails.set(key, tail);
    // Once nothing waits behind it, the key goes.
    void tail.then(() => {
      if (this.tails.get(key) === tail) this.tails.delete(key);
    });
    return result;
  }
}

/** A task's folder is filled, snapshotted, read and removed one at a time. */
export const folderLock = (taskId: string) => `folder:${taskId}`;
