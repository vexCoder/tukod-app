// What the app's settings read and do through the query cache: the saved
// workflows, and stopping every session's turn.
import {useMutation, useSuspenseQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** The saved workflows, in order: new tasks copy the first. */
export function useSavedWorkflows() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.workflows.listWorkflows.queryOptions());
}

export function useStopAllSessions() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.stopAllSessions.mutationOptions());
}
