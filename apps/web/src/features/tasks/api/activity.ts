// What was said and done in a task, through the query cache, and what the
// person says in it. The board's stream asks for it again as things happen.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {doersOf} from '../utils/task/activity';
import {useRefreshTask} from './tasks';

/**
 * Everything logged for the task, from every session that worked on it,
 * each with who it's from: a named agent's name, or `tukod` for its story.
 */
export function useTaskEvents(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.listEvents.queryOptions({id: taskId}));
}

/** The agent that answers a comment that names none, by name; `null` if none can. `undefined` until known. */
export function useAnswerer(taskId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.tasks.board.answererOf.queryOptions({taskId})).data;
}

/** The agent that last did each work item, by the item's number, as far as is known. */
export function useDoers(taskId: string): ReadonlyMap<number, string> {
  const trpc = useTRPC();
  const {data} = useQuery(trpc.tasks.listEvents.queryOptions({id: taskId}));
  return useMemo(() => doersOf(data ?? []), [data]);
}

/** A comment: it goes in the activity, and an agent answers it. */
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
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.codeComments.listComments.queryKey({
              taskId: task.id,
            }),
          }),
        ]),
    }),
  );
}
