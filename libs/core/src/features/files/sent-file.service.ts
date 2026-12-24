import {randomUUID} from 'node:crypto';
import {mkdir, rm, stat, writeFile} from 'node:fs/promises';
import {
  basename,
  extname,
  isAbsolute,
  join,
  relative,
  resolve,
} from 'node:path';
import type {PromptFile} from '@tukod/infra-agent';
import {SentFileNotFoundError, SentFileTooLargeError} from './files.errors';

/** The largest file sent, in bytes. */
export const LARGEST_SENT = 50 * 1024 * 1024;

/** How long a kept file's name can be. */
const LONGEST_NAME = 120;

export interface SentFileServiceDeps {
  /** Where they are kept, outside every repo. */
  sentFileRoot: string;
}

/**
 * The files the person sends with a message or comment, for the agent to read
 * where they are kept. Each chat and each task has a folder of its own, by its
 * id, which goes when it is deleted.
 */
export class SentFileService {
  private readonly root: string;

  constructor({sentFileRoot}: SentFileServiceDeps) {
    this.root = resolve(sentFileRoot);
  }

  /** The folder of a chat's or a task's files, made if it's missing. */
  async folderOf(ownerId: string): Promise<string> {
    const folder = this.pathOf(ownerId);
    await mkdir(folder, {recursive: true});
    return folder;
  }

  /** Keeps a copy of a file to send, by its own name, apart from any other of that name. */
  async keepFile(
    ownerId: string,
    {name, content}: {name: string; content: Uint8Array},
  ): Promise<PromptFile> {
    if (content.byteLength > LARGEST_SENT)
      throw new SentFileTooLargeError(name);
    const safe = safeName(name);
    const folder = join(this.pathOf(ownerId), randomUUID());
    await mkdir(folder, {recursive: true});
    const path = join(folder, safe);
    await writeFile(path, content);
    return {name: safe, path, size: content.byteLength};
  }

  /** The files at these paths, in their order. One that isn't this chat's or task's is refused. */
  async findFiles(ownerId: string, paths: string[]): Promise<PromptFile[]> {
    return Promise.all(
      paths.map(path => this.fileAt(this.pathOf(ownerId), path)),
    );
  }

  /** The kept file at `path`, whoever's it is. */
  findFile(path: string): Promise<PromptFile> {
    return this.fileAt(this.root, path);
  }

  /** Lets go of one that isn't sent after all. */
  async dropFile(ownerId: string, path: string): Promise<void> {
    const file = await this.fileAt(this.pathOf(ownerId), path);
    await rm(resolve(file.path, '..'), {recursive: true, force: true});
  }

  /** Deletes all of a chat's or a task's. */
  async forgetFiles(ownerId: string): Promise<void> {
    await rm(this.pathOf(ownerId), {
      recursive: true,
      force: true,
      // Windows lets go of a file its reader just closed a moment late.
      maxRetries: 3,
    });
  }

  /** A folder right inside the root, whatever the id has in it. */
  private pathOf(ownerId: string): string {
    if (!/^[\w-]+$/.test(ownerId)) throw new SentFileNotFoundError(ownerId);
    return join(this.root, ownerId);
  }

  private async fileAt(folder: string, path: string): Promise<PromptFile> {
    const whole = resolve(path);
    const inside = relative(folder, whole);
    const found =
      inside === '' || inside.startsWith('..') || isAbsolute(inside)
        ? null
        : await stat(whole).catch(() => null);
    if (!found?.isFile()) throw new SentFileNotFoundError(path);
    return {name: basename(whole), path: whole, size: found.size};
  }
}

/** The name as every system takes it: no folders, none of what Windows refuses, and not too long. */
function safeName(name: string): string {
  const plain = name
    .replace(/[<>:"/\\|?*]/g, '_')
    // eslint-disable-next-line no-control-regex
    .replace(/[\u0000-\u001f]/g, '_')
    .replace(/[. ]+$/, '');
  const named =
    plain === '' || /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(plain)
      ? `_${plain}`
      : plain;
  if (named.length <= LONGEST_NAME) return named;
  const end = extname(named).slice(0, 20);
  return `${named.slice(0, LONGEST_NAME - end.length)}${end}`;
}
