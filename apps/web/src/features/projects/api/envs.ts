// A project's envs through the query cache. What is in one is read when it is
// opened, and forgotten once it is closed: it holds passwords.
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** What is in an env now; in Default for `null`. */
export function useEnvFiles(projectId: string, id: string | null) {
  const trpc = useTRPC();
  return useQuery(
    trpc.projects.envs.readEnv.queryOptions(
      {projectId, id},
      {staleTime: 0, gcTime: 0},
    ),
  );
}

/** Reads the list again once an env is added, renamed or removed. */
function useListAgain(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: trpc.projects.envs.listEnvs.queryKey({projectId}),
    });
}

export function useAddEnv(projectId: string) {
  const trpc = useTRPC();
  const onSuccess = useListAgain(projectId);
  return useMutation(trpc.projects.envs.addEnv.mutationOptions({onSuccess}));
}

export function useRenameEnv(projectId: string) {
  const trpc = useTRPC();
  const onSuccess = useListAgain(projectId);
  return useMutation(trpc.projects.envs.renameEnv.mutationOptions({onSuccess}));
}

export function useRemoveEnv(projectId: string) {
  const trpc = useTRPC();
  const onSuccess = useListAgain(projectId);
  return useMutation(trpc.projects.envs.removeEnv.mutationOptions({onSuccess}));
}

/** Saves what is in an env, which shows at once. */
export function useSaveEnv(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.envs.saveEnv.mutationOptions({
      onSuccess: (_, {id, files}) =>
        queryClient.setQueryData(
          trpc.projects.envs.readEnv.queryKey({projectId, id}),
          files,
        ),
    }),
  );
}
