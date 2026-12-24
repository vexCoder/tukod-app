import {router} from '../trpc/procedure';
import {aboutRouter} from './about.router';
import {codingAgentRouter} from './coding-agent.router';
import {dialogsRouter} from './dialogs.router';
import {projectRouter} from './project.router';
import {searchRouter} from './search.router';
import {sentFileRouter} from './sent-file.router';
import {sessionRouter} from './session.router';
import {settingsRouter} from './settings.router';
import {taskRouter} from './task.router';
import {windowRouter} from './window.router';
import {workflowRouter} from './workflow.router';

/**
 * Everything the UI can call, one part per feature, served over Electron IPC.
 * The UI imports only its type.
 */
export const appRouter = router({
  about: aboutRouter,
  codingAgents: codingAgentRouter,
  dialogs: dialogsRouter,
  projects: projectRouter,
  search: searchRouter,
  sentFiles: sentFileRouter,
  sessions: sessionRouter,
  settings: settingsRouter,
  tasks: taskRouter,
  workflows: workflowRouter,
  window: windowRouter,
});

export type AppRouter = typeof appRouter;
