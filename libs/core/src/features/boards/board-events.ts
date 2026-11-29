/**
 * Tells whoever watches a task's board that something on it changed: a work
 * item added, edited, moved or removed. What changed is read afresh.
 */
export class BoardEvents {
  private readonly watchers = new Map<string, Set<() => void>>();

  /** Something on the task's board changed. */
  changed(taskId: string): void {
    // A copy, so a watcher that starts or stops while it is told doesn't
    // change who hears of this change.
    const watchers = Array.from(this.watchers.get(taskId) ?? []);
    for (const watcher of watchers) watcher();
  }

  /** Calls `watcher` each time the task's board changes, until it is stopped. */
  watch(taskId: string, watcher: () => void): () => void {
    const watchers = this.watchers.get(taskId) ?? new Set();
    watchers.add(watcher);
    this.watchers.set(taskId, watchers);
    return () => {
      watchers.delete(watcher);
      if (watchers.size === 0 && this.watchers.get(taskId) === watchers) {
        this.watchers.delete(taskId);
      }
    };
  }
}
