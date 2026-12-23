// What several domains read of a project's envs and files, through the query
// cache: what there is to pick from, never what is in them.
import {useSuspenseQuery} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** The envs added, by name. Default, the project's own .env files, isn't among them. */
export function useEnvs(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.envs.listEnvs.queryOptions({projectId}),
  );
}

/** The files git ignores that its tasks get, with their versions, by path. */
export function useFiles(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.files.listFiles.queryOptions({projectId}),
  );
}
