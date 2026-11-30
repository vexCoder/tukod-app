// What several domains read of projects, through the query cache: the list
// and one project.
import {useSuspenseQuery} from '@tanstack/react-query';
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
