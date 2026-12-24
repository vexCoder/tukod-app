import {join, resolve} from 'node:path';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {ScratchService} from './scratch.service';

const calls = vi.hoisted(() => ({
  mkdir: vi.fn<(path: string, options: unknown) => Promise<void>>(),
  removeFolder: vi.fn<(folder: string) => Promise<void>>(),
}));
vi.mock('node:fs/promises', () => ({mkdir: calls.mkdir}));
vi.mock('@tukod/infra-git', () => ({removeFolder: calls.removeFolder}));

const root = resolve('/tukod/scratch');
const service = new ScratchService({scratchRoot: root});
const folder = join(root, 'TUK', 'TUK-12');

beforeEach(() => {
  calls.mkdir.mockReset().mockResolvedValue();
  calls.removeFolder.mockReset().mockResolvedValue();
});

describe('ScratchService', () => {
  it("has a folder for each task, by its key, in its project's, without making it", () => {
    expect(service.pathOf('TUK-12')).toBe(folder);
    expect(service.pathOf('A1-2')).toBe(join(root, 'A1', 'A1-2'));
    expect(calls.mkdir).not.toHaveBeenCalled();
  });

  it('makes the folder, and those it is in, when it is asked for', async () => {
    expect(await service.folderOf('TUK-12')).toBe(folder);
    expect(calls.mkdir.mock.calls).toEqual([[folder, {recursive: true}]]);
  });

  it("deletes only the task's own, and says why it can't", async () => {
    await service.removeFolder('TUK-12');
    expect(calls.removeFolder.mock.calls).toEqual([[folder]]);

    const inUse = new Error('in use');
    calls.removeFolder.mockRejectedValueOnce(inUse);
    await expect(service.removeFolder('TUK-12')).rejects.toBe(inUse);
  });
});
