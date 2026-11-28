import {router} from '../trpc/procedure';
import {dialogsRouter} from './dialogs.router';
import {projectRouter} from './project.router';

/**
 * Everything the UI can call, one part per feature, served over Electron IPC.
 * The UI imports only its type.
 */
export const appRouter = router({
  dialogs: dialogsRouter,
  projects: projectRouter,
});

export type AppRouter = typeof appRouter;
