// A project's tags through the query cache: the list, the work items they
// are on, and each change, which every list holding a tag shows at once.
import {
  useMutation,
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useTasks} from '@/features/tasks/api/tasks';
import type {BoardWorkItem, WorkItem} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {withoutTag} from '../utils/usage';

export function useTags(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.tags.listTags.queryOptions({projectId}),
  );
}

/** Every work item of the project's tasks, each task's from its own list. */
export function useProjectWorkItems(projectId: string): WorkItem[] {
  const trpc = useTRPC();
  const {data: tasks} = useTasks(projectId);
  return useSuspenseQueries({
    queries: tasks.map(task =>
      trpc.tasks.workItems.listWorkItems.queryOptions({taskId: task.id}),
    ),
    combine: results => results.flatMap(result => result.data),
  });
}

export function useAddTag(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.tags.addTag.mutationOptions({
      onSuccess: tag =>
        queryClient.setQueryData(
          trpc.projects.tags.listTags.queryKey({projectId}),
          old => (old ? [...old, tag] : [tag]),
        ),
    }),
  );
}

export function useRenameTag(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.tags.renameTag.mutationOptions({
      onSuccess: (_, {id, name}) =>
        queryClient.setQueryData(
          trpc.projects.tags.listTags.queryKey({projectId}),
          old => old?.map(t => (t.id === id ? {...t, name: name.trim()} : t)),
        ),
    }),
  );
}

/** Removes the tag, and takes it off the facts and work items the cache holds. */
export function useRemoveTag(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.tags.removeTag.mutationOptions({
      onSuccess: (_, {id}) => {
        const untag = <T extends {tagIds: string[]}>(item: T) =>
          withoutTag(item, id);
        queryClient.setQueryData(
          trpc.projects.tags.listTags.queryKey({projectId}),
          old => old?.filter(t => t.id !== id),
        );
        queryClient.setQueryData(
          trpc.projects.facts.listFacts.queryKey({projectId}),
          old => old?.map(untag),
        );
        queryClient.setQueriesData<WorkItem[]>(
          {queryKey: trpc.tasks.workItems.listWorkItems.pathKey()},
          old => old?.map(untag),
        );
        queryClient.setQueriesData<BoardWorkItem[]>(
          {queryKey: trpc.tasks.board.listWorkItems.pathKey()},
          old => old?.map(untag),
        );
      },
    }),
  );
}
