// A project's other folders through the query cache.
import {useQueryClient} from '@tanstack/react-query';
import {useUpdateProject} from '@/features/projects/api/projects';
import {useTRPC} from '@/lib/trpc';

/**
 * Sets the project's other folders, in order. The project shows them at
 * once, then as the backend kept them: each a full path.
 */
export function useSetFolders(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const update = useUpdateProject();
  return async (folders: string[]): Promise<void> => {
    await update.mutateAsync({id: projectId, folders});
    void queryClient.invalidateQueries({
      queryKey: trpc.projects.getProject.queryKey({id: projectId}),
    });
  };
}
