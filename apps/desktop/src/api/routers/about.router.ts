import {procedure, router} from '../trpc/procedure';

/** tukod itself, as About shows it. */
export const aboutRouter = router({
  /** Its version, where its database is, and its own folder, where a chat with no project runs. */
  about: procedure.query(({ctx}) => ({
    version: ctx.appInfo.version,
    databasePath: ctx.appInfo.databasePath,
    homeDir: ctx.appInfo.homeDir,
  })),
  /** Opens the database's folder with the file picked. */
  showDatabase: procedure.mutation(({ctx}) =>
    ctx.fileShower.showInFolder(ctx.appInfo.databasePath),
  ),
});
