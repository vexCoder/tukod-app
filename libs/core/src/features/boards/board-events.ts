/**
 * Tells whoever watches the boards that something about a task changed: it
 * was made, edited, moved or removed, or a work item of it was. What changed
 * is read afresh.
 */
export class BoardEvents {
  private readonly watchers = new Set<(taskId: string) => void>();

  /** Something about the task changed. */
  changed(taskId: string): void {
    // A copy, so a watcher that starts or stops while it is told doesn't
    // change who hears of this change.
    for (const watcher of Array.from(this.watchers)) watcher(taskId);
  }

  /** Calls `watcher` with each task that changes, until it is stopped. */
  watch(watcher: (taskId: string) => void): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }
}
