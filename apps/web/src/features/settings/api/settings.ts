// What the app's settings read through the query cache.
import {useSuspenseQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** The saved workflows, in order: new tasks copy the first. */
export function useSavedWorkflows() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.workflows.listWorkflows.queryOptions());
}
