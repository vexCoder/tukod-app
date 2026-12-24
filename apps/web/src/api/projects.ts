// What several domains read of projects, through the query cache: the list
// and one project.
import {useQueryClient, useSuspenseQuery} from '@tanstack/react-query';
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

/** Reads the project's details, envs and files again as soon as an agent changes one. */
export function useProjectChanges(projectId: string): void {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  useSubscription(
    trpc.projects.watchChanges.subscriptionOptions(undefined, {
      onData: changed => {
        if (changed !== projectId) return;
        for (const queryKey of [
          trpc.projects.facts.listFacts.queryKey({projectId}),
          trpc.projects.labels.listLabels.queryKey({projectId}),
          trpc.projects.envs.pathKey(),
          trpc.projects.files.pathKey(),
        ]) {
          void queryClient.invalidateQueries({queryKey});
        }
      },
    }),
  );
}
