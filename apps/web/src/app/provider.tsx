import {
  QueryClient,
  QueryClientProvider,
  useQuery,
} from '@tanstack/react-query';
import {MotionProvider} from '@tukod/ui';
import {type ReactNode, useLayoutEffect} from 'react';
import type {Api} from '@/lib/api';
import {TRPCProvider, useTRPC} from '@/lib/trpc';
import {applyLook, clearLook} from '@/utils/look';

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

/**
 * The query cache, the API's hooks over it, and the person's look: theme,
 * text size and motion. `loadLook` reads the look as it starts, as the app
 * does; without it, the look follows the settings once a screen reads them.
 */
export function AppProvider({
  api,
  queryClient,
  loadLook,
  children,
}: {
  api: Api;
  queryClient: QueryClient;
  loadLook?: boolean;
  children: ReactNode;
}) {
  return (
    <QueryClientProvider client={queryClient}>
      <TRPCProvider trpcClient={api} queryClient={queryClient}>
        <LookProvider load={loadLook ?? false}>{children}</LookProvider>
      </TRPCProvider>
    </QueryClientProvider>
  );
}

/**
 * Puts the saved look on the whole window as soon as it is known and again
 * on each change, and takes it off when the app goes.
 */
function LookProvider({load, children}: {load: boolean; children: ReactNode}) {
  const trpc = useTRPC();
  const {data: look} = useQuery(
    trpc.settings.getSettings.queryOptions(undefined, {enabled: load}),
  );
  const theme = look?.theme;
  const textSize = look?.textSize;
  const reduceMotion = look?.reduceMotion;
  // Before paint, so a change made inside a view transition is in its picture.
  useLayoutEffect(() => {
    if (theme === undefined || textSize === undefined) return;
    applyLook(document.documentElement, {
      theme,
      textSize,
      reduceMotion: reduceMotion ?? null,
    });
  }, [theme, textSize, reduceMotion]);
  useLayoutEffect(() => () => clearLook(document.documentElement), []);
  return (
    <MotionProvider reduceMotion={reduceMotion}>{children}</MotionProvider>
  );
}
