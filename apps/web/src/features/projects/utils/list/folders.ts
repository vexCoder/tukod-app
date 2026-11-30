/** The last part of a folder's path, on Windows or anywhere else. */
export function folderName(folder: string): string {
  return folder.split(/[\\/]/).filter(Boolean).pop() ?? folder;
}

/** The branch to start from: `dev` if there is one, then `main`, then the first. */
export function defaultBaseBranch(branches: string[]): string {
  if (branches.includes('dev')) return 'dev';
  if (branches.includes('main')) return 'main';
  return branches[0] ?? '';
}

/**
 * The key tukod makes from a name when none is given: its first three
 * letters or digits, in capitals, starting with a letter. tukod is TUK; a
 * name with no letters gets P.
 */
export function suggestKey(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return letters.replace(/^[0-9]+/, '').slice(0, 3) || 'P';
}

/** The folders with one more at the end, unless it is there already. */
export function withFolder(folders: string[], folder: string): string[] {
  return folders.includes(folder) ? folders : [...folders, folder];
}

/** The folders without one, keeping the order of the rest. */
export function withoutFolder(folders: string[], folder: string): string[] {
  return folders.filter(f => f !== folder);
}

/** The folders with one moved to another place, the rest keeping their order. */
export function movedFolder(
  folders: string[],
  from: number,
  to: number,
): string[] {
  if (from === to || from < 0 || from >= folders.length) return folders;
  const moved = [...folders];
  const [folder] = moved.splice(from, 1);
  moved.splice(Math.max(0, Math.min(to, moved.length)), 0, folder!);
  return moved;
}
