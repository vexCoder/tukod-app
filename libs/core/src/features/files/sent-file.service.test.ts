import {dirname, join, resolve} from 'node:path';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {SentFileNotFoundError, SentFileTooLargeError} from './files.errors';
import {LARGEST_SENT, SentFileService} from './sent-file.service';

/** The disk by full path: a file's size, or a folder. */
const disk = vi.hoisted(() => new Map<string, number | 'folder'>());
vi.mock('node:fs/promises', () => ({
  mkdir: (path: string) => {
    disk.set(path, 'folder');
    return Promise.resolve();
  },
  writeFile: (path: string, content: Uint8Array) => {
    disk.set(path, content.byteLength);
    return Promise.resolve();
  },
  rm: (path: string) => {
    for (const key of disk.keys()) {
      if (key.startsWith(path)) disk.delete(key);
    }
    return Promise.resolve();
  },
  stat: (path: string) => {
    const found = disk.get(path);
    return found === undefined
      ? Promise.reject(new Error(`ENOENT: ${path}`))
      : Promise.resolve({
          isFile: () => found !== 'folder',
          size: found === 'folder' ? 0 : found,
        });
  },
}));

const root = resolve('/tukod/sent-files');
const service = new SentFileService({sentFileRoot: root});
const content = new Uint8Array([1, 2, 3]);
const kept = () =>
  [...disk.entries()].filter(([, is]) => is !== 'folder').map(([path]) => path);

beforeEach(() => disk.clear());

describe('SentFileService', () => {
  it("keeps each file in its chat's or task's folder, by its own name, apart from another of that name", async () => {
    const one = await service.keepFile('t1', {name: 'plan v2.pdf', content});
    const two = await service.keepFile('t1', {name: 'plan v2.pdf', content});

    expect(one).toEqual({name: 'plan v2.pdf', path: one.path, size: 3});
    expect(dirname(dirname(one.path))).toBe(join(root, 't1'));
    expect(two.path).not.toBe(one.path);
    expect(kept()).toEqual([one.path, two.path]);
  });

  it.each([
    ['../../evil.sh', '.._.._evil.sh'],
    ['C:\\a\\b.txt', 'C__a_b.txt'],
    ['what?.txt', 'what_.txt'],
    ['line\nbreak.txt', 'line_break.txt'],
    ['dots...', 'dots'],
    ['..', '_'],
    ['', '_'],
    ['con.txt', '_con.txt'],
    [`${'a'.repeat(200)}.pdf`, `${'a'.repeat(116)}.pdf`],
  ])('keeps %j under a name every system takes', async (name, expected) => {
    const file = await service.keepFile('t1', {name, content});

    expect(file.name).toBe(expected);
    expect(dirname(dirname(file.path))).toBe(join(root, 't1'));
  });

  it('refuses one over 50 MB, keeping nothing', async () => {
    const big = {name: 'film.mp4', content: new Uint8Array(LARGEST_SENT + 1)};

    await expect(service.keepFile('t1', big)).rejects.toStrictEqual(
      new SentFileTooLargeError('film.mp4'),
    );
    expect(LARGEST_SENT).toBe(52_428_800);
    expect(kept()).toEqual([]);
  });

  it("finds a chat's or task's own files, in the order asked, and refuses any other path", async () => {
    const one = await service.keepFile('t1', {name: 'a.txt', content});
    const two = await service.keepFile('t1', {name: 'b.txt', content});
    const other = await service.keepFile('t2', {name: 'c.txt', content});
    const outside = resolve('/secrets/key.pem');
    disk.set(outside, 9);

    expect(await service.findFiles('t1', [two.path, one.path])).toEqual([
      two,
      one,
    ]);
    for (const path of [
      other.path,
      outside,
      dirname(one.path),
      join(root, 't1', '..', '..', '..', 'secrets', 'key.pem'),
      join(root, 't1', 'gone.txt'),
    ]) {
      await expect(service.findFiles('t1', [path])).rejects.toStrictEqual(
        new SentFileNotFoundError(path),
      );
    }
    expect(await service.findFile(other.path)).toEqual(other);
    await expect(service.findFile(outside)).rejects.toStrictEqual(
      new SentFileNotFoundError(outside),
    );
  });

  it("drops one, or all of a chat's or task's, and nothing else", async () => {
    const one = await service.keepFile('t1', {name: 'a.txt', content});
    const two = await service.keepFile('t1', {name: 'b.txt', content});
    const other = await service.keepFile('t2', {name: 'c.txt', content});

    await expect(service.dropFile('t1', other.path)).rejects.toStrictEqual(
      new SentFileNotFoundError(other.path),
    );
    await service.dropFile('t1', one.path);
    expect(kept()).toEqual([two.path, other.path]);
    await service.forgetFiles('t1');

    expect(kept()).toEqual([other.path]);
  });

  it('makes the folder asked for, and takes no id that leads out of its own', async () => {
    expect(await service.folderOf('t1')).toBe(join(root, 't1'));
    expect(disk.get(join(root, 't1'))).toBe('folder');

    for (const id of ['..', '', 'a/b']) {
      await expect(service.forgetFiles(id)).rejects.toStrictEqual(
        new SentFileNotFoundError(id),
      );
    }
  });
});
