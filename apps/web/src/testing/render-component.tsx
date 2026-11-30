import {
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
  Outlet,
  RouterProvider,
} from '@tanstack/react-router';
import {type ReactNode, Suspense} from 'react';
import {render} from 'vitest-browser-react';
import {AppProvider, createQueryClient} from '@/app/provider';
import {
  BarCellsSlot,
  BarSlots,
  BarStartSlot,
} from '@/components/layout/bar-slots';
import {createApi} from '@/lib/api';
import {FakeBackend} from './fake-backend';
import {fakeLink} from './fake-link';

/** One component, and where it sits: the route it is under and the URL. */
export interface Mounted {
  ui: ReactNode;
  /** The route's path with its params, like `/projects/$projectId/facts`. */
  route?: string;
  /** The URL open, like `/projects/project-1/facts`. Defaults to `route`. */
  path?: string;
}

/**
 * One component on its own, over a backend in memory that `setup` fills
 * first, through its API where it likes; those calls aren't in `calls`.
 * Around it are what the app puts around every screen: the query cache, the
 * API's hooks, a router at `path`, and the window bar's slots, shown above.
 */
export async function renderComponent(
  setup: (
    backend: FakeBackend,
  ) => ReactNode | Mounted | Promise<ReactNode | Mounted>,
) {
  const backend = new FakeBackend();
  const given = await setup(backend);
  backend.calls.splice(0);
  const {
    ui,
    route = '/',
    path = route,
  } = isMounted(given) ? given : {ui: given};

  const queryClient = createQueryClient();
  const api = createApi(fakeLink(backend.api));
  const rootRoute = createRootRoute({
    component: () => (
      <BarSlots>
        <header aria-label="Window bar">
          <BarStartSlot />
          <BarCellsSlot />
        </header>
        <Outlet />
      </BarSlots>
    ),
  });
  const componentRoute = createRoute({
    getParentRoute: () => rootRoute,
    path: route,
    component: () => <Suspense>{ui}</Suspense>,
  });
  const history = createMemoryHistory({initialEntries: [path]});
  const router = createRouter({
    routeTree: rootRoute.addChildren([componentRoute]),
    history,
    // Anywhere else the component sends you is only a place in the history.
    defaultNotFoundComponent: () => null,
  });
  const screen = await render(
    <AppProvider api={api} queryClient={queryClient}>
      <RouterProvider router={router} />
    </AppProvider>,
  );
  return {backend, history, queryClient, screen};
}

function isMounted(given: ReactNode | Mounted): given is Mounted {
  return typeof given === 'object' && given !== null && 'ui' in given;
}
