import {RouterProvider, type RouterHistory} from '@tanstack/react-router';
import {useState} from 'react';
import type {Api} from '@/lib/api';
import {createTrpc} from '@/lib/trpc';
import {AppProvider, createQueryClient} from './provider';
import {createAppRouter} from './router';

/** The app, over the API: the query cache, the API's hooks, the person's look, and the routes. */
export function App({api, history}: {api: Api; history?: RouterHistory}) {
  const [queryClient] = useState(createQueryClient);
  const [router] = useState(() =>
    createAppRouter({queryClient, trpc: createTrpc(api, queryClient)}, history),
  );
  return (
    <AppProvider api={api} queryClient={queryClient} loadLook>
      <RouterProvider router={router} />
    </AppProvider>
  );
}
