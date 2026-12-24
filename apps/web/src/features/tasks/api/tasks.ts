// Tasks through the query cache: one task, and making, changing, cancelling,
// restoring, archiving
// and deleting one, which show on the board and in the project's
// list at once. A project's list, which other domains read too, is in
// `@/api/tasks`; its board is in `./board`.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import type {Task} from '@/lib/api';
import {useTRPC, useTRPCClient} from '@/lib/trpc';

type TaskRef = Pick<Task, 'id' | 'projectId'>;

/** The task, or `null` once it is gone. */
export function useTask(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.getTask.queryOptions({id: taskId}));
}

/** What the task has to do with the others. */
export function useTaskLinks(taskId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.tasks.listLinks.queryOptions({id: taskId}));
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

/** Gives the task another env, or other versions of its files, in its folder at once. */
export function useSetFiles(task: TaskRef) {
  const trpc = useTRPC();
  const onSuccess = useRefreshTask(task);
  return useMutation(trpc.tasks.setFiles.mutationOptions({onSuccess}));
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
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.listLinks.pathKey(),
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

/**
 * Archives the task or deletes it: its agents end, and its folder goes. It
 * says so at once wherever it shows, and settles once it is gone; what went
 * wrong is on the task.
 */
export function useCleanTask(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTask(task);
  const client = useTRPCClient();
  const {projectId, id} = task;
  const lists = [
    trpc.tasks.listTasks.queryKey({projectId}),
    trpc.tasks.board.listTasks.queryKey({projectId}),
  ] as const;
  return useMutation({
    mutationFn: (kind: 'archive' | 'delete') =>
      kind === 'archive'
        ? client.tasks.archiveTask.mutate({id})
        : client.tasks.deleteTask.mutate({id}),
    onMutate: kind => {
      const cleaning = {kind, error: null};
      queryClient.setQueryData(lists[0], old =>
        old?.map(t => (t.id === id ? {...t, cleaning} : t)),
      );
      queryClient.setQueryData(lists[1], old =>
        old?.map(t => (t.id === id ? {...t, cleaning} : t)),
      );
      queryClient.setQueryData(trpc.tasks.getTask.queryKey({id}), old =>
        old ? {...old, cleaning} : old,
      );
    },
    onSuccess: (_, kind) => {
      if (kind === 'archive') return;
      queryClient.setQueryData(lists[0], old => old?.filter(t => t.id !== id));
      queryClient.setQueryData(lists[1], old => old?.filter(t => t.id !== id));
      queryClient.setQueryData(trpc.tasks.getTask.queryKey({id}), null);
    },
    onSettled: () => refresh(),
  });
}

/** Changes a task's title, type, overview or scope. */
export function useUpdateTask(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.updateTask.mutationOptions({
      onSuccess: (_, {id, needs: _needs, scope: _scope, ...edit}) => {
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
