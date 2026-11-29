import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {RouterProvider} from '@tanstack/react-router';
import {useState} from 'react';
import type {Api} from './api';
import {TRPCProvider} from './query';
import {createAppRouter} from './router';

/** The app, over the API: the query cache, the API's hooks, and the routes. */
export function App({api}: {api: Api}) {
  const [queryClient] = useState(() => new QueryClient());
  const [router] = useState(() => createAppRouter({api, queryClient}));
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={api} queryClient={queryClient}>
        <RouterProvider router={router} />
      </TRPCProvider>
    </QueryClientProvider>
  );
}
