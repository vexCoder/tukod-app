// A project's labels through the query cache: the list, the work items they
// are on, and each change, which every list holding a label shows at once.
import {
  useMutation,
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useTasks} from '@/api/tasks';
import type {WorkItem} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {withoutLabel} from '../utils/labels/usage';

export function useLabels(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.labels.listLabels.queryOptions({projectId}),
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

export function useAddLabel(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.labels.addLabel.mutationOptions({
      onSuccess: label =>
        queryClient.setQueryData(
          trpc.projects.labels.listLabels.queryKey({projectId}),
          old => (old ? [...old, label] : [label]),
        ),
    }),
  );
}

export function useRenameLabel(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.labels.renameLabel.mutationOptions({
      onSuccess: (_, {id, name}) =>
        queryClient.setQueryData(
          trpc.projects.labels.listLabels.queryKey({projectId}),
          old => old?.map(t => (t.id === id ? {...t, name: name.trim()} : t)),
        ),
    }),
  );
}

/** Removes the label, and takes it off the facts and work items the cache holds. */
export function useRemoveLabel(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.projects.labels.removeLabel.mutationOptions({
      onSuccess: (_, {id}) => {
        const unlabel = <T extends {labelIds: string[]}>(item: T) =>
          withoutLabel(item, id);
        queryClient.setQueryData(
          trpc.projects.labels.listLabels.queryKey({projectId}),
          old => old?.filter(t => t.id !== id),
        );
        queryClient.setQueryData(
          trpc.projects.facts.listFacts.queryKey({projectId}),
          old => old?.map(unlabel),
        );
        queryClient.setQueriesData<WorkItem[]>(
          {queryKey: trpc.tasks.workItems.listWorkItems.pathKey()},
          old => old?.map(unlabel),
        );
      },
    }),
  );
}
