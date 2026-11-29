import {QueryClient} from '@tanstack/react-query';
import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from '@tanstack/react-router';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {Api} from './api';
import {createAppRouter, NotFound, RouteError} from './router';

/** The app's router at `path`, with an API nothing on these screens calls. */
async function appAt(path: string) {
  const router = createAppRouter(
    {api: {} as Api, queryClient: new QueryClient()},
    createMemoryHistory({initialEntries: [path]}),
  );
  await render(<RouterProvider router={router} />);
  return router;
}

describe('the router', () => {
  it('shows NotFound at an address no screen is at, with a way back to the projects', async () => {
    const router = await appAt('/nope');

    await expect
      .element(page.getByRole('heading', {name: 'Not found'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('link', {name: '← Projects'}))
      .toHaveAttribute('href', '/');
    expect(router.options.defaultNotFoundComponent).toBe(NotFound);
    expect(router.options.defaultErrorComponent).toBe(RouteError);
  });

  it('shows what broke a screen, with a way back to the projects', async () => {
    const rootRoute = createRootRoute({
      component: () => {
        throw new Error('The board is gone.');
      },
      errorComponent: RouteError,
    });
    const router = createRouter({
      routeTree: rootRoute,
      history: createMemoryHistory({initialEntries: ['/']}),
    });

    await render(<RouterProvider router={router} />);

    await expect
      .element(page.getByRole('heading', {name: 'Something went wrong'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The board is gone.');
    await expect
      .element(page.getByRole('link', {name: '← Projects'}))
      .toBeVisible();
  });
});
