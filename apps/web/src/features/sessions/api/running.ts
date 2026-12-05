// The sessions running in every project, kept current by their stream, and
// stopping them: one, or all of them at once.
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import type {RunningSession} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

const NONE: RunningSession[] = [];

/**
 * Every project's sessions that work or wait on you, newest first, each
 * keeping its place: none until the backend says.
 */
export function useRunningSessions(): RunningSession[] {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const {data} = useQuery(trpc.sessions.listRunning.queryOptions());
  useSubscription(
    trpc.sessions.watchRunning.subscriptionOptions(undefined, {
      onData: sessions =>
        queryClient.setQueryData(
          trpc.sessions.listRunning.queryKey(),
          sessions,
        ),
    }),
  );
  return data ?? NONE;
}

/** Stops one running session's turn and drops its queue; its row leaves at once. */
export function useStopRunning() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.stopSession.mutationOptions({
      onSuccess: (_, {sessionId}) =>
        queryClient.setQueryData(trpc.sessions.listRunning.queryKey(), old =>
          old?.filter(s => s.sessionId !== sessionId),
        ),
    }),
  );
}

/** Stops every session in every project, and drops everything queued. */
export function useStopAllSessions() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.stopAllSessions.mutationOptions({
      onSuccess: () =>
        queryClient.setQueryData(trpc.sessions.listRunning.queryKey(), []),
    }),
  );
}
