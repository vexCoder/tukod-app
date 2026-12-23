import {eq} from 'drizzle-orm';
import type {
  AppSettingsChanges,
  AppSettingsRecord,
  AppSettingsRepository,
} from '../types';
import type {RepositoryContext} from './context';

/** The one row's id. */
const APP = 'app';

const NONE: AppSettingsRecord = {
  theme: null,
  textSize: null,
  codeFont: null,
  diffFont: null,
  reduceMotion: null,
  worktreeRoot: null,
};

export class DrizzleAppSettingsRepository implements AppSettingsRepository {
  constructor(private readonly ctx: RepositoryContext) {}

  async getSettings(): Promise<AppSettingsRecord> {
    const {appSettings} = this.ctx.tables;
    const [row] = await this.ctx.db
      .select({
        theme: appSettings.theme,
        textSize: appSettings.textSize,
        codeFont: appSettings.codeFont,
        diffFont: appSettings.diffFont,
        reduceMotion: appSettings.reduceMotion,
        worktreeRoot: appSettings.worktreeRoot,
      })
      .from(appSettings)
      .where(eq(appSettings.id, APP))
      .limit(1);
    return row ?? NONE;
  }

  async setSettings(changes: AppSettingsChanges): Promise<void> {
    const {appSettings} = this.ctx.tables;
    const updatedAt = new Date();
    // Made with what is given, or only what is given changed, in one
    // statement, so two at once both land.
    await this.ctx.transaction(db =>
      db
        .insert(appSettings)
        .values({id: APP, ...NONE, ...changes, updatedAt})
        .onConflictDoUpdate({
          target: appSettings.id,
          set: {...changes, updatedAt},
        }),
    );
  }
}
