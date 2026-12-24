import {mkdir} from 'node:fs/promises';
import {join, resolve} from 'node:path';
import {removeFolder} from '@tukod/infra-git';

export interface ScratchServiceDeps {
  /** Where they are, outside every repo: one folder per project key inside it. */
  scratchRoot: string;
}

/**
 * Each task's scratch folder: where its agents, all of them, put what they
 * make only to try or test something. It is apart from the task's copy of the
 * project, so nothing in it is ever a change, and it goes with the task when
 * that is deleted.
 */
export class ScratchService {
  private readonly root: string;

  constructor({scratchRoot}: ScratchServiceDeps) {
    this.root = resolve(scratchRoot);
  }

  /** Where the folder of the task with this key is: `<root>/TUK/TUK-12`. */
  pathOf(taskKey: string): string {
    const projectKey = taskKey.slice(0, taskKey.lastIndexOf('-'));
    return join(this.root, projectKey, taskKey);
  }

  /** The task's folder, made if it's missing. */
  async folderOf(taskKey: string): Promise<string> {
    const folder = this.pathOf(taskKey);
    await mkdir(folder, {recursive: true});
    return folder;
  }

  /**
   * Deletes the task's folder with all in it. One that a program is still in
   * is refused.
   */
  async removeFolder(taskKey: string): Promise<void> {
    await removeFolder(this.pathOf(taskKey));
  }
}
