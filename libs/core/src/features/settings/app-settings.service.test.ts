import {join, resolve} from 'node:path';
import type {
  AppSettingsRecord,
  AppSettingsRepository,
  ProjectRecord,
  ProjectRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {type AppSettings, AppSettingsService} from './app-settings.service';
import type {FolderAccess} from './folder-access';
import {
  WorktreeRootInProjectError,
  WorktreeRootNotWritableError,
} from './settings.errors';

const base = resolve('/work');
const ownFolder = join(base, 'tukod', 'worktrees');
const app = join(base, 'projects', 'app');

/**
 * Mocks that answer the way the real ones do: the repository keeps what it
 * is given, one project is saved, and only the folders given can be
 * written to.
 */
function setup({writable = [] as string[]} = {}) {
  let saved: AppSettingsRecord = {
    theme: null,
    textSize: null,
    codeFont: null,
    diffFont: null,
    reduceMotion: null,
    worktreeRoot: null,
  };
  const appSettingsRepository = {
    getSettings: vi
      .fn<AppSettingsRepository['getSettings']>()
      .mockImplementation(() => Promise.resolve({...saved})),
    setSettings: vi
      .fn<AppSettingsRepository['setSettings']>()
      .mockImplementation(changes => {
        saved = {...saved, ...changes};
        return Promise.resolve();
      }),
  };
  const projectRepository = {
    listProjects: vi
      .fn<ProjectRepository['listProjects']>()
      .mockResolvedValue([{id: 'p1', key: 'APP', path: app} as ProjectRecord]),
  };
  const folderAccess = {
    canWrite: vi
      .fn<FolderAccess['canWrite']>()
      .mockImplementation(path => Promise.resolve(writable.includes(path))),
  };
  const service = new AppSettingsService({
    appSettingsRepository,
    projectRepository: projectRepository as unknown as ProjectRepository,
    folderAccess,
    worktreeRoot: ownFolder,
  });
  return {service, appSettingsRepository, folderAccess};
}

describe('getSettings', () => {
  it("is Dark, Normal, Iosevka 14 medium and tukod's own folder until others are set, with the system's motion", async () => {
    const {service} = setup();

    expect(await service.getSettings()).toEqual({
      theme: 'dark',
      textSize: 'normal',
      codeFont: {family: 'Iosevka', size: 14, weight: 'medium'},
      // Diffs are drawn as other code is.
      diffFont: null,
      reduceMotion: null,
      worktreeRoot: ownFolder,
      defaultWorktreeRoot: ownFolder,
    });
    expect(await service.worktreeRoot()).toBe(ownFolder);
  });
});

describe('updateLook', () => {
  it('saves only what changed, and tells each listener the settings after it', async () => {
    const {service, appSettingsRepository} = setup();
    const heard = vi.fn<(settings: AppSettings) => void>();
    service.onChange(heard);

    const after = await service.updateLook({
      theme: 'wove',
      reduceMotion: false,
    });

    const expected = {
      theme: 'wove',
      textSize: 'normal',
      codeFont: {family: 'Iosevka', size: 14, weight: 'medium'},
      diffFont: null,
      reduceMotion: false,
      worktreeRoot: ownFolder,
      defaultWorktreeRoot: ownFolder,
    };
    expect(appSettingsRepository.setSettings).toHaveBeenCalledExactlyOnceWith({
      theme: 'wove',
      reduceMotion: false,
    });
    expect(after).toEqual(expected);
    expect(heard).toHaveBeenCalledExactlyOnceWith(expected);
  });

  it("keeps diffs' own code font apart from the rest's, until it is given up", async () => {
    const {service} = setup();
    const small = {
      family: 'JetBrains Mono',
      size: 12,
      weight: 'regular',
    } as const;
    const big = {family: 'Iosevka', size: 18, weight: 'bold'} as const;

    await service.updateLook({diffFont: big});
    expect(await service.updateLook({codeFont: small})).toMatchObject({
      codeFont: small,
      diffFont: big,
    });

    expect(await service.updateLook({diffFont: null})).toMatchObject({
      codeFont: small,
      diffFont: null,
    });
  });

  it('stops telling a listener once it is stopped', async () => {
    const {service} = setup();
    const heard = vi.fn<(settings: AppSettings) => void>();
    const stop = service.onChange(heard);

    stop();
    await service.updateLook({textSize: 'large'});

    expect(heard).not.toHaveBeenCalled();
    expect((await service.getSettings()).textSize).toBe('large');
  });
});

describe('setWorktreeRoot', () => {
  it('puts new tasks’ folders in a folder outside every project that it can write to', async () => {
    const elsewhere = join(base, 'worktrees');
    const {service, folderAccess} = setup({writable: [elsewhere]});
    const heard = vi.fn<(settings: AppSettings) => void>();
    service.onChange(heard);

    const after = await service.setWorktreeRoot(elsewhere);

    expect(folderAccess.canWrite).toHaveBeenCalledExactlyOnceWith(elsewhere);
    expect(after.worktreeRoot).toBe(elsewhere);
    expect(after.defaultWorktreeRoot).toBe(ownFolder);
    expect(await service.worktreeRoot()).toBe(elsewhere);
    expect(heard).toHaveBeenCalledExactlyOnceWith(after);
  });

  it('takes a folder beside a project whose name starts the same', async () => {
    const beside = join(base, 'projects', 'app-worktrees');
    const {service} = setup({writable: [beside]});

    expect((await service.setWorktreeRoot(beside)).worktreeRoot).toBe(beside);
  });

  it("refuses a project's own folder, or one inside it, without trying to write there", async () => {
    const inside = join(app, 'worktrees');
    const {service, appSettingsRepository, folderAccess} = setup({
      writable: [app, inside],
    });

    await expect(service.setWorktreeRoot(inside)).rejects.toStrictEqual(
      new WorktreeRootInProjectError(inside),
    );
    await expect(service.setWorktreeRoot(app)).rejects.toStrictEqual(
      new WorktreeRootInProjectError(app),
    );
    expect(folderAccess.canWrite).not.toHaveBeenCalled();
    expect(appSettingsRepository.setSettings).not.toHaveBeenCalled();
    expect(await service.worktreeRoot()).toBe(ownFolder);
  });

  it("refuses a folder it can't write to", async () => {
    const locked = join(base, 'locked');
    const {service, appSettingsRepository} = setup();

    await expect(service.setWorktreeRoot(locked)).rejects.toStrictEqual(
      new WorktreeRootNotWritableError(locked),
    );
    expect(appSettingsRepository.setSettings).not.toHaveBeenCalled();
  });

  it("goes back to tukod's own folder with null, checking nothing", async () => {
    const elsewhere = join(base, 'worktrees');
    const {service, folderAccess} = setup({writable: [elsewhere]});
    await service.setWorktreeRoot(elsewhere);
    folderAccess.canWrite.mockClear();

    const after = await service.setWorktreeRoot(null);

    expect(after.worktreeRoot).toBe(ownFolder);
    expect(folderAccess.canWrite).not.toHaveBeenCalled();
  });
});
