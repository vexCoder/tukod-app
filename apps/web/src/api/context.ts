// Reading a session's context, which asks the agent once its turn is over,
// for every domain that shows one.
import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** Reads a session's context now; its last report follows. */
export function useReadContext() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.readContext.mutationOptions({
      onSettled: (_report, _error, {sessionId}) =>
        queryClient.invalidateQueries({
          queryKey: trpc.sessions.lastContext.queryKey({sessionId}),
        }),
    }),
  );
}
