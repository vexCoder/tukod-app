// How many files a diff changes, as the sidebar counts a task's Changes.

/** How many files a unified diff, as git prints it, changes: one header each. */
export function changedFiles(patch: string): number {
  return patch.split('\n').filter(line => line.startsWith('diff --git '))
    .length;
}
