// What was said and done in a task, through the query cache, and what the
// person says in it. The board's stream asks for it again as things happen.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useRefreshTask} from './tasks';

/**
 * Everything logged for the task, from every session that worked on it,
 * each with who it's from: a named agent's name, or `tukod` for its story.
 */
export function useTaskEvents(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.listEvents.queryOptions({id: taskId}));
}

/** The agents a comment that names none goes to now, by name. `undefined` until known. */
export function useCommentReaders(taskId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.tasks.board.commentReaders.queryOptions({taskId})).data;
}

/** A comment: it goes in the activity, and to the agent of the task's column. */
export function useCommentOnTask(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.board.commentOnTask.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.tasks.listEvents.queryKey({id: taskId}),
        }),
    }),
  );
}

/**
 * Asks for changes to what was done: its work items are to do again, or a
 * new one is made, and the task goes back to where its work is done.
 */
export function useRequestChanges(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.board.requestChanges.mutationOptions({
      onSuccess: () =>
        Promise.all([
          refresh(),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.listEvents.queryKey({id: task.id}),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.workItems.listWorkItems.queryKey({
              taskId: task.id,
            }),
          }),
        ]),
    }),
  );
}
