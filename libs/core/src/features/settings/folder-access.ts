import {randomUUID} from 'node:crypto';
import {mkdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';

/** Whether tukod can keep files in a folder. */
export interface FolderAccess {
  /** Makes the folder if it's missing; `false` if it can't, or can't write there. */
  canWrite(path: string): Promise<boolean>;
}

/** Tries it: makes the folder, then writes a file there and removes it. */
export class NodeFolderAccess implements FolderAccess {
  async canWrite(path: string): Promise<boolean> {
    try {
      await mkdir(path, {recursive: true});
      const probe = join(path, `.tukod-${randomUUID()}`);
      await writeFile(probe, '');
      await rm(probe);
      return true;
    } catch {
      return false;
    }
  }
}
