/**
 * Says when an agent's tools changed what a project keeps, its facts or its
 * labels, so a screen showing them reads them again.
 */
export class ProjectEvents {
  private readonly watchers = new Set<(projectId: string) => void>();

  /** The project's facts or labels changed. */
  changed(projectId: string): void {
    // A copy, so a watcher that starts or stops while it is told doesn't
    // change who hears of this change.
    for (const watcher of Array.from(this.watchers)) watcher(projectId);
  }

  /** Calls `watcher` with each project changed, until it is stopped. */
  watch(watcher: (projectId: string) => void): () => void {
    this.watchers.add(watcher);
    return () => {
      this.watchers.delete(watcher);
    };
  }
}
