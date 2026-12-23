import {lstat, readdir, rm, unlink} from 'node:fs/promises';
import {join} from 'node:path';

/** How long a program gets to leave a folder before it can't be removed. */
const WAIT_MS = 10_000;

/** How long between two tries. */
const RETRY_MS = 200;

/** What a system says of a file or folder that a program still uses. */
const IN_USE = new Set(['EBUSY', 'EPERM', 'EACCES', 'ENOTEMPTY']);

/** A program still runs in the folder, or has a file of it open. */
export class FolderInUseError extends Error {
  override readonly name = 'FolderInUseError';

  constructor(readonly path: string) {
    super(`A program is still using ${path}, so it can't be removed.`);
  }
}

/**
 * Removes the folder with everything in it, and is through only once it is
 * gone. Links in it go first, as links: what they lead to is never touched.
 * A program that is still in it gets `waitMs` to leave.
 */
export async function removeFolder(
  folder: string,
  waitMs = WAIT_MS,
): Promise<void> {
  const until = Date.now() + waitMs;
  for (;;) {
    try {
      await removeLinks(folder);
      await rm(folder, {recursive: true, force: true});
    } catch (error) {
      if (!IN_USE.has(codeOf(error))) throw error;
    }
    if (await isGone(folder)) return;
    if (Date.now() >= until) throw new FolderInUseError(folder);
    await new Promise(resolve => setTimeout(resolve, RETRY_MS));
  }
}

/** Takes out every link in the folder, at any depth, following none. */
async function removeLinks(folder: string): Promise<void> {
  const entries = await readdir(folder, {withFileTypes: true}).catch(
    (error: unknown) => {
      if (codeOf(error) === 'ENOENT') return [];
      throw error;
    },
  );
  await Promise.all(
    entries.map(async entry => {
      const path = join(folder, entry.name);
      // A junction, which is how Windows links folders, is one too.
      if (entry.isSymbolicLink()) await unlink(path);
      else if (entry.isDirectory()) await removeLinks(path);
    }),
  );
}

async function isGone(folder: string): Promise<boolean> {
  return lstat(folder).then(
    () => false,
    (error: unknown) => codeOf(error) === 'ENOENT',
  );
}

function codeOf(error: unknown): string {
  const code = (error as {code?: unknown} | null)?.code;
  return typeof code === 'string' ? code : '';
}
