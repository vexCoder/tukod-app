/**
 * Says when a workflow was changed other than from its editor, as by a
 * chat's tools, so a screen showing it reads it again.
 */
export class WorkflowEvents {
  private readonly watchers = new Set<(workflowId: string) => void>();

  /** The workflow, or the board, changed. */
  changed(workflowId: string): void {
    // A copy, so a watcher that starts or stops while it is told doesn't
    // change who hears of this change.
    for (const watcher of Array.from(this.watchers)) watcher(workflowId);
  }

  /** Calls `watcher` with each workflow changed, until it is stopped. */
  watch(watcher: (workflowId: string) => void): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }
}
