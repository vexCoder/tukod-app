// Tasks through the query cache: one task, and making, changing, cancelling,
// restoring and removing one, which show on the board and in the project's
// list at once. A project's list, which other domains read too, is in
// `@/api/tasks`; its board is in `./board`.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

type TaskRef = Pick<Task, 'id' | 'projectId'>;

/** The task, or `null` once it is gone. */
export function useTask(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.getTask.queryOptions({id: taskId}));
}

export function useCreateTask() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.createTask.mutationOptions({
      onSuccess: task => {
        queryClient.setQueryData(
          trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
          old => (old ? [...old, task] : [task]),
        );
        queryClient.setQueryData(
          trpc.tasks.getTask.queryKey({id: task.id}),
          task,
        );
        return queryClient.invalidateQueries({
          queryKey: trpc.tasks.board.listTasks.queryKey({
            projectId: task.projectId,
          }),
        });
      },
    }),
  );
}

/** Asks again where the task is, and what its card says. */
export function useRefreshTask(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.board.listTasks.queryKey({
          projectId: task.projectId,
        }),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.getTask.queryKey({id: task.id}),
      }),
    ]);
}

export function useCancelTask(task: TaskRef) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.cancelTask.mutationOptions({onSuccess: refresh}),
  );
}

export function useRestoreTask(task: TaskRef) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.restoreTask.mutationOptions({onSuccess: refresh}),
  );
}

export function useRemoveTask(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.removeTask.mutationOptions({
      onSuccess: () => {
        queryClient.setQueryData(
          trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
          old => old?.filter(t => t.id !== task.id),
        );
        queryClient.setQueryData(
          trpc.tasks.board.listTasks.queryKey({projectId: task.projectId}),
          old => old?.filter(t => t.id !== task.id),
        );
        queryClient.setQueryData(
          trpc.tasks.getTask.queryKey({id: task.id}),
          null,
        );
      },
    }),
  );
}

/** Changes a task's title, type, goal or scope. */
export function useUpdateTask(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.updateTask.mutationOptions({
      onSuccess: (_, {id, ...edit}) => {
        queryClient.setQueryData(trpc.tasks.getTask.queryKey({id}), old =>
          old
            ? {
                ...old,
                ...Object.fromEntries(
                  Object.entries(edit).filter(([, v]) => v !== undefined),
                ),
                ...(edit.title !== undefined && {title: edit.title.trim()}),
              }
            : old,
        );
        return refresh();
      },
    }),
  );
}
