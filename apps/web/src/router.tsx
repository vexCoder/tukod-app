// The app's screens, by route. The history lives in the URL's hash, since
// Electron loads the built app from disk, where real paths don't resolve.
import type {QueryClient} from '@tanstack/react-query';
import {
  createHashHistory,
  createRootRouteWithContext,
  createRoute,
  createRouter,
  getRouteApi,
  Link,
  Outlet,
  useNavigate,
  type ErrorComponentProps,
  type RouterHistory,
} from '@tanstack/react-router';
import type {ReactNode} from 'react';
import {messageOf, type Api} from './api';
import {ProjectScreen} from './ProjectScreen';
import {ProjectsScreen} from './ProjectsScreen';

/** What every route can reach, in its loader and its component. */
export interface RouterContext {
  api: Api;
  queryClient: QueryClient;
}

const rootRoute = createRootRouteWithContext<RouterContext>()({
  component: Outlet,
});

const projectsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: Projects,
});

const projectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/projects/$projectId',
  component: Project,
});

const routeTree = rootRoute.addChildren([projectsRoute, projectRoute]);

/**
 * The app's router. A link to nothing shows NotFound, and a screen that
 * breaks shows RouteError, each with a way back to the projects.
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
  });
}

/** What shows at an address no screen is at. */
export function NotFound(): ReactNode {
  return (
    <main className="projects">
      <h1>Not found</h1>
      <p>Nothing is at this address.</p>
      <Link to="/">← Projects</Link>
    </main>
  );
}

/** What shows when a screen breaks, saying why. */
export function RouteError({error}: ErrorComponentProps): ReactNode {
  return (
    <main className="projects">
      <h1>Something went wrong</h1>
      <p role="alert">{messageOf(error)}</p>
      <Link to="/">← Projects</Link>
    </main>
  );
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>;
  }
}

const root = getRouteApi('__root__');
const project = getRouteApi('/projects/$projectId');

function Projects(): ReactNode {
  const {api} = root.useRouteContext();
  const navigate = useNavigate();
  return (
    <ProjectsScreen
      api={api}
      onOpen={projectId =>
        void navigate({to: '/projects/$projectId', params: {projectId}})
      }
    />
  );
}

function Project(): ReactNode {
  const {api} = root.useRouteContext();
  const {projectId} = project.useParams();
  const navigate = useNavigate();
  return (
    <ProjectScreen
      api={api}
      projectId={projectId}
      onBack={() => void navigate({to: '/'})}
    />
  );
}
