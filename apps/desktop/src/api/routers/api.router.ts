import {router} from '../trpc/procedure';
import {dialogsRouter} from './dialogs.router';
import {projectRouter} from './project.router';
import {sessionRouter} from './session.router';
import {taskRouter} from './task.router';
import {windowRouter} from './window.router';
import {workflowRouter} from './workflow.router';

/**
 * Everything the UI can call, one part per feature, served over Electron IPC.
 * The UI imports only its type.
 */
export const appRouter = router({
  dialogs: dialogsRouter,
  projects: projectRouter,
  sessions: sessionRouter,
  tasks: taskRouter,
  workflows: workflowRouter,
  window: windowRouter,
});

export type AppRouter = typeof appRouter;
