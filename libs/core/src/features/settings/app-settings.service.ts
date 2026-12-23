import {isAbsolute, relative, resolve} from 'node:path';
import type {
  AppSettingsRepository,
  CodeFont,
  ProjectRepository,
  TextSize,
  Theme,
} from '@tukod/infra-db';
import type {FolderAccess} from './folder-access';
import {
  WorktreeRootInProjectError,
  WorktreeRootNotWritableError,
} from './settings.errors';

export interface AppSettingsServiceDeps {
  appSettingsRepository: AppSettingsRepository;
  projectRepository: ProjectRepository;
  folderAccess: FolderAccess;
  /** tukod's own folder for tasks' folders, used until another is picked. */
  worktreeRoot: string;
}

/** tukod's own settings, for every project, as they apply now. */
export interface AppSettings {
  theme: Theme;
  textSize: TextSize;
  /** What all code is drawn in: diffs, code blocks and command output. */
  codeFont: CodeFont;
  /** What diffs are drawn in instead; `null` is the same as other code. */
  diffFont: CodeFont | null;
  /** `null` until it's set here: the system's own applies. */
  reduceMotion: boolean | null;
  /** Where new tasks' folders go. */
  worktreeRoot: string;
  /** tukod's own folder for them. */
  defaultWorktreeRoot: string;
}

/** Code until it is set. */
const CODE_FONT: CodeFont = {family: 'Iosevka', size: 14, weight: 'medium'};

/** How tukod looks, to change. */
export type LookChanges = Partial<
  Pick<
    AppSettings,
    'theme' | 'textSize' | 'codeFont' | 'diffFont' | 'reduceMotion'
  >
>;

/** Hears the settings as they are after each change. */
export type SettingsListener = (settings: AppSettings) => void;

/**
 * tukod's own settings: how it looks, and where new tasks' folders go. A
 * task keeps its folders where they were made.
 */
export class AppSettingsService {
  private readonly appSettingsRepository: AppSettingsRepository;
  private readonly projectRepository: ProjectRepository;
  private readonly folderAccess: FolderAccess;
  private readonly defaultRoot: string;
  private readonly listeners = new Set<SettingsListener>();

  constructor({
    appSettingsRepository,
    projectRepository,
    folderAccess,
    worktreeRoot,
  }: AppSettingsServiceDeps) {
    this.appSettingsRepository = appSettingsRepository;
    this.projectRepository = projectRepository;
    this.folderAccess = folderAccess;
    this.defaultRoot = worktreeRoot;
  }

  /**
   * Each as set, or its default: Dark, Normal, Iosevka 14 medium,
   * and tukod's own folder.
   */
  async getSettings(): Promise<AppSettings> {
    const saved = await this.appSettingsRepository.getSettings();
    return {
      theme: saved.theme ?? 'dark',
      textSize: saved.textSize ?? 'normal',
      codeFont: saved.codeFont ?? CODE_FONT,
      diffFont: saved.diffFont,
      reduceMotion: saved.reduceMotion,
      worktreeRoot: saved.worktreeRoot ?? this.defaultRoot,
      defaultWorktreeRoot: this.defaultRoot,
    };
  }

  /** Where new tasks' folders go now. */
  async worktreeRoot(): Promise<string> {
    return (await this.getSettings()).worktreeRoot;
  }

  /** Changes what is given; the rest stays. */
  async updateLook(changes: LookChanges): Promise<AppSettings> {
    await this.appSettingsRepository.setSettings(changes);
    return this.changed();
  }

  /**
   * Puts new tasks' folders in `path`, or back in tukod's own folder with
   * `null`. Refuses a folder in a project, or one tukod can't write to.
   */
  async setWorktreeRoot(path: string | null): Promise<AppSettings> {
    const root = path === null ? null : resolve(path);
    if (root !== null) {
      for (const project of await this.projectRepository.listProjects()) {
        if (isWithin(project.path, root)) {
          throw new WorktreeRootInProjectError(root);
        }
      }
      if (!(await this.folderAccess.canWrite(root))) {
        throw new WorktreeRootNotWritableError(root);
      }
    }
    await this.appSettingsRepository.setSettings({worktreeRoot: root});
    return this.changed();
  }

  /** Calls `listener` after each change, until it is stopped. */
  onChange(listener: SettingsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private async changed(): Promise<AppSettings> {
    const settings = await this.getSettings();
    for (const listener of this.listeners) listener(settings);
    return settings;
  }
}

/** Whether `path` is `folder` itself or inside it. */
function isWithin(folder: string, path: string): boolean {
  const rel = relative(resolve(folder), path);
  return !rel.startsWith('..') && !isAbsolute(rel);
}
