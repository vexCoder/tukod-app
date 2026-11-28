import {router} from '../trpc/procedure';
import {dialogsRouter} from './dialogs.router';
import {projectRouter} from './project.router';
import {sessionRouter} from './session.router';

/**
 * Everything the UI can call, one part per feature, served over Electron IPC.
 * The UI imports only its type.
 */
export const appRouter = router({
  dialogs: dialogsRouter,
  projects: projectRouter,
  sessions: sessionRouter,
});

export type AppRouter = typeof appRouter;
