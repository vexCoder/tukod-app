// What several domains read of projects, through the query cache: the list
// and one project.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import {useTRPC} from '@/lib/trpc';

export function useProjects() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.projects.listProjects.queryOptions());
}

/** The project, or `null` once it is gone. */
export function useProject(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.getProject.queryOptions({id: projectId}),
  );
}

/**
 * What the project's .env files connect to on other computers, by name. They
 * are read each time it is asked for: `undefined` until then, and when they
 * can't be.
 */
export function useEnvLogins(projectId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.projects.envLogins.listLogins.queryOptions({projectId}));
}

export function usePickLogins(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.envLogins.pickLogins.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.projects.envLogins.listLogins.queryKey({projectId}),
        }),
    }),
  );
}

/** Reads the project's facts and tags again as soon as an agent changes one. */
export function useProjectChanges(projectId: string): void {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  useSubscription(
    trpc.projects.watchChanges.subscriptionOptions(undefined, {
      onData: changed => {
        if (changed !== projectId) return;
        for (const queryKey of [
          trpc.projects.facts.listFacts.queryKey({projectId}),
          trpc.projects.tags.listTags.queryKey({projectId}),
        ]) {
          void queryClient.invalidateQueries({queryKey});
        }
      },
    }),
  );
}
