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
import {messageOf} from '@/lib/api';
import type {Trpc} from '@/lib/trpc';
import {usePlaces} from '@/stores/places';
import {AppFrame} from './layout/AppFrame';
import {
  BoardRoute,
  ChangesRoute,
  FactsRoute,
  FirstLaunchRoute,
  FoldersRoute,
  OverviewRoute,
  PlanRoute,
  NoWorkflowsRoute,
  ProjectLayout,
  SettingsRoute,
  TagsRoute,
  TasksRoute,
  WorkflowRoute,
  WorkflowsLayout,
  WorkItemRoute,
} from './routes';

/** What every route can reach, in its loader and its component. */
export interface RouterContext {
  queryClient: QueryClient;
  trpc: Trpc;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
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
        to: '/projects/$projectId/tasks',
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
    ]);
    if (project) usePlaces.getState().setLastProject(projectId);
  },
  component: ProjectLayout,
});

const projectIndexRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: '/',
  beforeLoad: ({params}) => {
    throw redirect({to: '/projects/$projectId/tasks', params});
  },
});

const tasksRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'tasks',
  // Each row's line and counts come from its task's board and questions.
  loader: async ({context: {queryClient, trpc}, params: {projectId}}) => {
    const tasks = await queryClient.ensureQueryData(
      trpc.tasks.listTasks.queryOptions({projectId}),
    );
    await Promise.all(
      tasks.flatMap(({id: taskId}) => [
        queryClient.prefetchQuery(
          trpc.tasks.board.getBoard.queryOptions({taskId}),
        ),
        queryClient.prefetchQuery(
          trpc.tasks.board.listWorkItems.queryOptions({taskId}),
        ),
        queryClient.prefetchQuery(
          trpc.tasks.questions.listQuestions.queryOptions({taskId}),
        ),
      ]),
    );
  },
  component: TasksRoute,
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
        trpc.projects.tags.listTags.queryOptions({projectId}),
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
        trpc.projects.tags.listTags.queryOptions({projectId}),
      ),
    ]),
  component: FactsRoute,
});

const tagsRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'tags',
  // A tag counts the work items it is on, in every task.
  loader: async ({context: {queryClient, trpc}, params: {projectId}}) => {
    const [, , tasks] = await Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.facts.listFacts.queryOptions({projectId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.tags.listTags.queryOptions({projectId}),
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
  component: TagsRoute,
});

const foldersRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'folders',
  component: FoldersRoute,
});

/** A task's pages, under its project. */
const taskRoute = createRoute({
  getParentRoute: () => projectRoute,
  path: 'tasks/$taskId',
  loader: ({context: {queryClient, trpc}, params: {taskId}}) =>
    queryClient.ensureQueryData(trpc.tasks.getTask.queryOptions({id: taskId})),
  component: Outlet,
});

const taskIndexRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: '/',
  beforeLoad: ({params}) => {
    throw redirect({to: '/projects/$projectId/tasks/$taskId/board', params});
  },
});

const planRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'plan',
  loader: ({context: {queryClient, trpc}, params: {taskId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.tasks.questions.listQuestions.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.goals.listGoals.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listWorkItems.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({taskId}),
      ),
    ]),
  component: PlanRoute,
});

const boardRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'board',
  // The board's work items carry their cards' test counts.
  loader: ({context: {queryClient, trpc}, params: {taskId, projectId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listWorkItems.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.projects.tags.listTags.queryOptions({projectId}),
      ),
    ]),
  component: BoardRoute,
});

/**
 * The task's Changes: its work items beside the picked one's diff. `item`
 * picks a work item by number; without it, the whole task.
 */
const changesRoute = createRoute({
  getParentRoute: () => taskRoute,
  path: 'changes',
  validateSearch: (search: Record<string, unknown>): {item?: number} => {
    const item = Number(search.item);
    return Number.isInteger(item) && item > 0 ? {item} : {};
  },
  loader: ({context: {queryClient, trpc}, params: {taskId}}) =>
    Promise.all([
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listWorkItems.queryOptions({taskId}),
      ),
    ]),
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
      queryClient.ensureQueryData(
        trpc.tasks.board.getBoard.queryOptions({taskId}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.board.listWorkItems.queryOptions({taskId}),
      ),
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
        trpc.projects.tags.listTags.queryOptions({projectId}),
      ),
    ]),
  component: WorkItemRoute,
});

const workflowsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/workflows',
  loader: ({context: {queryClient, trpc}}) =>
    Promise.all([
      queryClient.ensureQueryData(trpc.workflows.listWorkflows.queryOptions()),
      queryClient.ensureQueryData(trpc.workflows.nodeTypes.queryOptions()),
      queryClient.ensureQueryData(trpc.projects.listProjects.queryOptions()),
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
  // On a task's board, `follow` lights up a work item's run, by number.
  validateSearch: (search: Record<string, unknown>): {follow?: number} => {
    const follow = Number(search.follow);
    return Number.isInteger(follow) && follow > 0 ? {follow} : {};
  },
  // A task's board is named by its task.
  loader: async ({context: {queryClient, trpc}, params: {workflowId}}) => {
    const {workflow} = await queryClient.ensureQueryData(
      trpc.workflows.getWorkflow.queryOptions({id: workflowId}),
    );
    if (workflow.taskId !== null) {
      await queryClient.ensureQueryData(
        trpc.tasks.getTask.queryOptions({id: workflow.taskId}),
      );
    }
  },
  component: WorkflowRoute,
});

const settingsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/settings',
  loader: async ({context: {queryClient, trpc}}) => {
    const [, projects] = await Promise.all([
      queryClient.ensureQueryData(trpc.workflows.listWorkflows.queryOptions()),
      queryClient.ensureQueryData(trpc.projects.listProjects.queryOptions()),
    ]);
    // The last project's sidebar shows beside Settings: its project, tasks
    // and chats, read before it shows, so it doesn't wait on them.
    const last = usePlaces.getState().lastProjectId;
    if (last === null || !projects.some(p => p.id === last)) return;
    await Promise.all([
      queryClient.ensureQueryData(
        trpc.projects.getProject.queryOptions({id: last}),
      ),
      queryClient.ensureQueryData(
        trpc.tasks.listTasks.queryOptions({projectId: last}),
      ),
      queryClient.ensureQueryData(
        trpc.sessions.listProjectSessions.queryOptions({projectId: last}),
      ),
    ]);
  },
  component: SettingsRoute,
});

const routeTree = rootRoute.addChildren([
  homeRoute,
  projectRoute.addChildren([
    projectIndexRoute,
    tasksRoute,
    overviewRoute,
    factsRoute,
    tagsRoute,
    foldersRoute,
    taskRoute.addChildren([
      taskIndexRoute,
      planRoute,
      boardRoute,
      changesRoute,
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
        <Link to="/" className="text-body text-accent">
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
