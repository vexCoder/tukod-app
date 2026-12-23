import {isAbsolute, posix, relative, resolve, sep} from 'node:path';
import {
  BlankVersionNameError,
  OutsideProjectError,
  VersionNameTakenError,
} from './files.errors';

/** What the project's own .env files, and its own version of a file, are called. */
export const DEFAULT = 'Default';

/** Whether two names are the same to the person. */
export const sameName = (a: string, b: string) =>
  a.trim().toLowerCase() === b.trim().toLowerCase();

/** The name, trimmed; refused if it is blank, Default, or one of `others`. */
export function checkedName(name: string, others: readonly string[]): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new BlankVersionNameError();
  const taken = [DEFAULT, ...others].find(other => sameName(other, trimmed));
  if (taken !== undefined) throw new VersionNameTakenError(taken);
  return trimmed;
}

/** Whether the path names a .env file, as git's ignored ones are looked for. */
export const isEnvFile = (path: string) =>
  /^\.env(\..+)?$/.test(posix.basename(path));

/**
 * The path as the project's files are kept: from its folder, with forward
 * slashes. Takes a full path too. One outside the folder, the folder itself
 * or something in its .git is refused.
 */
export function pathInProject(folder: string, path: string): string {
  const typed = path.trim();
  const way = relative(folder, resolve(folder, typed));
  const inside = way.split(sep).join('/');
  const [first] = inside.split('/');
  if (
    typed === '' ||
    inside === '' ||
    first === '..' ||
    first?.toLowerCase() === '.git' ||
    // Another drive on Windows has no way from here: it stays a full path.
    isAbsolute(way)
  ) {
    throw new OutsideProjectError(typed);
  }
  return inside;
}
