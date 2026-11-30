import {QueryClient, QueryClientProvider} from '@tanstack/react-query';
import {MotionProvider} from '@tukod/ui';
import type {ReactNode} from 'react';
import type {Api} from '@/lib/api';
import {TRPCProvider} from '@/lib/trpc';

/**
 * The query cache every call goes through. A refusal is an answer, not a
 * failed connection, so nothing is tried again.
 */
export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {retry: false},
      mutations: {retry: false},
    },
  });
}

/** The query cache, the API's hooks over it, and the person's motion setting. */
export function AppProvider({
  api,
  queryClient,
  children,
}: {
  api: Api;
  queryClient: QueryClient;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={api} queryClient={queryClient}>
        <MotionProvider>{children}</MotionProvider>
      </TRPCProvider>
    </QueryClientProvider>
  );
}
