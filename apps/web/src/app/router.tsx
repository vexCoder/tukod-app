// The app's screens, by route. The history lives in the URL's hash, since
// Electron loads the built app from disk, where real paths don't resolve.
// Each route's loader fills the query cache first, so a screen shows whole.
import type {QueryClient} from '@tanstack/react-query';
import {
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  Link,
  Outlet,
  redirect,
  type ErrorComponentProps,
  type RouterHistory,
} from '@tanstack/react-router';
import type {ReactNode} from 'react';
import {pageOf, type SettingsPage} from '@/features/settings/utils/pages';
import {messageOf} from '@/lib/api';
import type {Trpc} from '@/lib/trpc';
import {
  TASKS_PAGES,
  type TasksPage,
  tasksPageOf,
  usePlaces,
} from '@/stores/places';
import {AppFrame} from './layout/AppFrame';
import {CommandCenter} from './palette/CommandCenter';
import {type PlanTab, tabOf} from '@/features/tasks/utils/task/tabs';
import {
  BoardRoute,
  ChangesRoute,
  EnvRoute,
  FactsRoute,
  FilesRoute,
  FirstLaunchRoute,
  FoldersRoute,
  ListRoute,
  OverviewRoute,
  NoWorkflowsRoute,
  ProjectLayout,
  SettingsRoute,
  LabelsRoute,
  TaskRoute,
  WorkflowRoute,
  WorkflowsLayout,
  PlaceRoute,
  WorkItemRoute,
} from './routes';

/** What every route can reach, in its loader and its component. */
export interface RouterContext {
  queryClient: QueryClient;
  trpc: Trpc;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: () => (
    <>
      <Outlet />
      {/* Over every screen, so that it stays open as they change. */}
      <CommandCenter />
    </>
  ),
});

/** The last project open, or the first; the first launch with none. */
const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  loader: async ({context: {queryClient, trpc}}) => {
    const projects = await queryClient.ensureQueryData(
      trpc.projects.listProjects.queryOptions(),
    );
    const last = usePlaces.getState().lastProjectId;
    const project = projects.find(p => p.id === last) ?? projects[0];
    if (project) {
      throw redirect({
        to: TASKS_PAGES[tasksPageOf(usePlaces.getState(), project.id)],
        params: {projectId: project.id},
      });
    }
  },
  component: FirstLaunchRoute,
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  loader: async ({context: {queryClient, trpc}, params: {projectId}}) => {
    const [project] = await Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.getProject.queryOptions({id: projectId}),
      ),
      queryClient.ensureQueryData(trpc.projects.listProjects.queryOptions()),
      queryClient.ensureQueryData(
        trpc.tasks.listTasks.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.sessions.listProjectSessions.queryOptions({projectId}),
      ),
      // What the sidebar counts.
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.facts.listFacts.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.labels.listLabels.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.envs.listEnvs.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.files.listFiles.queryOptions({projectId}),
      ),
    ]);
    if (project) usePlaces.getState().setLastProject(projectId);
  },
  component: ProjectLayout,
});

const projectIndexRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/',
  beforeLoad: ({params}) => {
    const page = tasksPageOf(usePlaces.getState(), params.projectId);
    throw redirect({to: TASKS_PAGES[page], params});
  },
});

/** What the board and the list of the project's tasks show, and that it was used last. */
const tasksLoader =
  (page: TasksPage) =>
  ({
    context: {queryClient, trpc},
    params: {projectId},
  }: {
    context: RouterContext;
    params: {projectId: string};
  }) => {
    usePlaces.getState().setTasksPage(projectId, page);
    return Promise.all([
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listTasks.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(trpc.workflows.listWorkflows.queryOptions()),
    ]);
  };

/** The project's tasks as a list. */
const listRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'list',
  loader: tasksLoader('list'),
  component: ListRoute,
});

/** The project's board. */
const boardRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'tasks',
  loader: tasksLoader('board'),
  component: BoardRoute,
});

const overviewRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'overview',
  loader: ({context: {queryClient, trpc}, params: {projectId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.facts.listFacts.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.labels.listLabels.queryOptions({projectId}),
      ),
    ]),
  component: OverviewRoute,
});

const factsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'facts',
  loader: ({context: {queryClient, trpc}, params: {projectId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.facts.listFacts.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.labels.listLabels.queryOptions({projectId}),
      ),
    ]),
  component: FactsRoute,
});

const labelsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'labels',
  // A label counts the work items it is on, in every task.
  loader: async ({context: {queryClient, trpc}, params: {projectId}}) => {
    const [, , tasks] = await Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.facts.listFacts.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.labels.listLabels.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.listTasks.queryOptions({projectId}),
      ),
    ]);
    await Promise.all(
      tasks.map(({id: taskId}) =>
        queryClient.prefetchQuery(
          trpc.tasks.workItems.listWorkItems.queryOptions({taskId}),
        ),
      ),
    );
  },
  component: LabelsRoute,
});

const foldersRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'folders',
  component: FoldersRoute,
});

const envRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'env',
  component: EnvRoute,
});

const filesRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'files',
  component: FilesRoute,
});

/** A task's pages, under its project: each shows where it is on the board. */
const taskRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'tasks/$taskId',
  loader: ({context: {queryClient, trpc}, params: {projectId, taskId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.tasks.getTask.queryOptions({id: taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listTasks.queryOptions({projectId}),
      ),
      // A task that is gone has none: its pages say so themselves.
      queryClient.prefetchQuery(
        trpc.tasks.workItems.listWorkItems.queryOptions({taskId}),
      ),
    ]),
  component: Outlet,
});

/**
 * The task's page. `tab` is the part of its plan that is open, so going back
 * to it opens the same one; without it, the page picks.
 */
const taskIndexRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: '/',
  loader: ({context: {queryClient, trpc}, params: {taskId}}) =>
    Promise.all([
      queryClient.prefetchQuery(
        trpc.tasks.questions.listQuestions.queryOptions({taskId}),
      ),
      queryClient.prefetchQuery(
        trpc.tasks.goals.listGoals.queryOptions({taskId}),
      ),
      queryClient.prefetchQuery(
        trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
      ),
      queryClient.prefetchQuery(
        trpc.tasks.listEvents.queryOptions({id: taskId}),
      ),
    ]),
  validateSearch: (search: Record<string, unknown>): {tab?: PlanTab} => {
    const tab = tabOf(search.tab);
    return tab === undefined ? {} : {tab};
  },
  component: TaskRoute,
});

/**
 * The task's Changes: its work items beside the picked one's diff. `item`
 * picks a work item by number; without it, all the task's changes.
 */
const changesRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'changes',
  validateSearch: (search: Record<string, unknown>): {item?: number} => {
    const item = Number(search.item);
    return Number.isInteger(item) && item > 0 ? {item} : {};
  },
  component: ChangesRoute,
});

const workItemRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'items/$number',
  params: {
    parse: ({number}) => ({number: Number(number)}),
    stringify: ({number}) => ({number: String(number)}),
  },
  loader: ({
    context: {queryClient, trpc},
    params: {taskId, number, projectId},
  }) =>
    Promise.all([
      // A number the task has no work item for is refused here; the page
      // itself says so, rather than the route breaking.
      queryClient.prefetchQuery(
        trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.goals.listGoals.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.labels.listLabels.queryOptions({projectId}),
      ),
    ]),
  component: WorkItemRoute,
});

/** A place in its scope, by its number, like 2 for S2; or `new`, one to add. */
const placeRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'scope/$place',
  params: {
    parse: ({place}): {place: number | 'new'} => ({
      place: place === 'new' ? place : Number(place),
    }),
    stringify: ({place}) => ({place: String(place)}),
  },
  component: PlaceRoute,
});

const workflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows',
  loader: ({context: {queryClient, trpc}}) =>
    Promise.all([
      queryClient.ensureQueryData(trpc.workflows.listWorkflows.queryOptions()),
      queryClient.ensureQueryData(trpc.workflows.nodeTypes.queryOptions()),
      queryClient.ensureQueryData(trpc.projects.listProjects.queryOptions()),
      // Its chats, those with no project, so the dock opens on one at once.
      queryClient.ensureQueryData(
        trpc.sessions.listProjectSessions.queryOptions({projectId: null}),
      ),
    ]),
  component: WorkflowsLayout,
});

const workflowsIndexRoute = createRoute({
  getParentRoute: () => workflowsRoute,
  path: '/',
  loader: async ({context: {queryClient, trpc}}) => {
    const [first] = await queryClient.ensureQueryData(
      trpc.workflows.listWorkflows.queryOptions(),
    );
    if (first) {
      throw redirect({
        to: '/workflows/$workflowId',
        params: {workflowId: first.id},
      });
    }
  },
  component: NoWorkflowsRoute,
});

const workflowRoute = createRoute({
  getParentRoute: () => workflowsRoute,
  path: '$workflowId',
  loader: ({context: {queryClient, trpc}, params: {workflowId}}) =>
    queryClient.ensureQueryData(
      trpc.workflows.getWorkflow.queryOptions({id: workflowId}),
    ),
  component: WorkflowRoute,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  // `page` is the page open; without it, Agents, where Settings opens.
  validateSearch: (search: Record<string, unknown>): {page?: SettingsPage} => {
    const page = pageOf(search.page);
    return page === 'agents' ? {} : {page};
  },
  // The coding agents are asked for as it opens, but not waited for: they
  // take seconds to start.
  loader: ({context: {queryClient, trpc}}) => {
    void queryClient.prefetchQuery(
      trpc.codingAgents.listAgents.queryOptions({}),
    );
    return Promise.all([
      queryClient.ensureQueryData(trpc.projects.listProjects.queryOptions()),
      queryClient.ensureQueryData(trpc.settings.getSettings.queryOptions()),
      queryClient.ensureQueryData(trpc.about.about.queryOptions()),
    ]);
  },
  component: SettingsRoute,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  projectRoute.addChildren([
    projectIndexRoute,
    listRoute,
    boardRoute,
    overviewRoute,
    factsRoute,
    labelsRoute,
    foldersRoute,
    envRoute,
    filesRoute,
    taskRoute.addChildren([
      taskIndexRoute,
      changesRoute,
      placeRoute,
      workItemRoute,
    ]),
  ]),
  workflowsRoute.addChildren([workflowsIndexRoute, workflowRoute]),
  settingsRoute,
]);

/**
 * The app's router. A link to nothing shows NotFound, and a screen that
 * breaks shows RouteError, each with a way back.
 */
export function createAppRouter(
  context: RouterContext,
  history: RouterHistory = createHashHistory(),
) {
  return createRouter({
    routeTree,
    context,
    history,
    defaultNotFoundComponent: NotFound,
    defaultErrorComponent: RouteError,
    // A screen whose data is a turn away shows nothing for that turn.
    defaultPendingMs: 400,
  });
}

/** What shows at an address no screen is at. */
export function NotFound(): ReactNode {
  return (
    <Problem title="Not found">
      <p className="text-body text-muted">Nothing is at this address.</p>
    </Problem>
  );
}

/** What shows when a screen breaks, saying why. */
export function RouteError({error}: ErrorComponentProps): ReactNode {
  return (
    <Problem title="Something went wrong">
      <p role="alert" className="text-body text-failed">
        {messageOf(error)}
      </p>
    </Problem>
  );
}

function Problem({title, children}: {title: string; children: ReactNode}) {
  return (
    <AppFrame>
      <div className="flex flex-col items-start gap-12 px-48 py-40">
        <h1 className="text-title font-semibold text-fg">{title}</h1>
        {children}
        <Link to="/" className="text-body text-accent-ink">
          ← Back to tukod
        </Link>
      </div>
    </AppFrame>
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}
