// Tasks through the query cache: one task, making, changing, cancelling,
// restoring, approving and removing one, which update the project's list and
// the task at once, asking again where one is, and watching a task's
// progress. A project's list, which other domains read too, is in
// `@/api/tasks`.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQueries,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import type {ColumnColor, Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {movedOn, sessionsChanged} from '../utils/list/progress';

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
      },
    }),
  );
}

/** Its status follows from its work items, so the backend says what it is now. */
function useRefreshTask(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.getTask.queryKey({id: task.id}),
      }),
    ]);
}

export function useCancelTask(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.cancelTask.mutationOptions({onSuccess: refresh}),
  );
}

export function useRestoreTask(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.restoreTask.mutationOptions({onSuccess: refresh}),
  );
}

/**
 * Approves the task: its End chains run, and its folders are deleted. Unless
 * `anyway`, what that would lose refuses it and comes back to be shown.
 * Approved, the task and its work items are asked for again, as its status
 * and folders changed.
 */
export function useApproveTask(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.approveTask.mutationOptions({
      onSuccess: result => {
        if (!result.approved) return;
        return Promise.all([
          refresh(),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.board.listWorkItems.queryKey({
              taskId: task.id,
            }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.workItems.listWorkItems.queryKey({
              taskId: task.id,
            }),
          }),
        ]);
      },
    }),
  );
}

export function useRemoveTask(task: Pick<Task, 'id' | 'projectId'>) {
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
          trpc.tasks.getTask.queryKey({id: task.id}),
          null,
        );
      },
    }),
  );
}

/**
 * A task's work items with their agents' sessions, its board's columns and
 * its questions, each `undefined` until it is in. While the task is underway
 * its board is watched: as work items move, the task's status is asked for
 * again, and as its agents start or stop, its questions are.
 */
export function useTaskProgress(
  task: Pick<Task, 'id' | 'projectId' | 'status'>,
) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const byTask = {taskId: task.id};
  const {data: items} = useQuery(
    trpc.tasks.board.listWorkItems.queryOptions(byTask),
  );
  const {data: board} = useQuery(
    trpc.tasks.board.getBoard.queryOptions(byTask),
  );
  const {data: questions} = useQuery(
    trpc.tasks.questions.listQuestions.queryOptions(byTask),
  );
  useSubscription(
    trpc.tasks.board.watchBoard.subscriptionOptions(byTask, {
      enabled: task.status !== 'cancelled' && task.status !== 'approved',
      onData: next => {
        const key = trpc.tasks.board.listWorkItems.queryKey(byTask);
        const before = queryClient.getQueryData(key);
        queryClient.setQueryData(key, next);
        if (before === undefined) return;
        if (movedOn(before, next)) {
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.listTasks.queryKey({
              projectId: task.projectId,
            }),
          });
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.getTask.queryKey({id: task.id}),
          });
        }
        if (sessionsChanged(before, next)) {
          // An agent may have asked a question on the turn it ended.
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.questions.listQuestions.queryKey(byTask),
          });
        }
      },
    }),
  );
  return {
    items,
    columns: board === undefined ? undefined : (board?.columns ?? []),
    questions,
  };
}

/** A saved workflow a new task can copy its board from, with its columns' colours. */
export interface WorkflowChoice {
  id: string;
  name: string;
  colors: ColumnColor[];
}

/** The saved workflows, in order: the first is the one new tasks copy by default. */
export function useWorkflowChoices(): WorkflowChoice[] {
  const trpc = useTRPC();
  const {data: workflows} = useSuspenseQuery(
    trpc.workflows.listWorkflows.queryOptions(),
  );
  const wholes = useSuspenseQueries({
    queries: workflows.map(w =>
      trpc.workflows.getWorkflow.queryOptions({id: w.id}),
    ),
  });
  return workflows.map((workflow, at) => ({
    id: workflow.id,
    name: workflow.name,
    colors: wholes[at]?.data.columns.map(c => c.color) ?? [],
  }));
}

/** Changes a task wherever the cache keeps it: in its project's list and on its own. */
function usePatchTask() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (task: Pick<Task, 'id' | 'projectId'>, edit: (old: Task) => Task) => {
    queryClient.setQueryData(
      trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
      old => old?.map(t => (t.id === task.id ? edit(t) : t)),
    );
    queryClient.setQueryData(trpc.tasks.getTask.queryKey({id: task.id}), old =>
      old ? edit(old) : old,
    );
  };
}

/** The task, or `null` once it is gone. */
export function useTask(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.getTask.queryOptions({id: taskId}));
}

/** Changes a task's title, type, goal or scope. */
export function useUpdateTask(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const patch = usePatchTask();
  return useMutation(
    trpc.tasks.updateTask.mutationOptions({
      onSuccess: (_, {id: _id, ...edit}) =>
        patch(task, old => ({
          ...old,
          ...Object.fromEntries(
            Object.entries(edit).filter(([, v]) => v !== undefined),
          ),
          ...(edit.title !== undefined && {title: edit.title.trim()}),
        })),
    }),
  );
}

/** Asks again where a task is, as its work items move. */
export function useRefreshTaskStatus() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (task: Pick<Task, 'id' | 'projectId'>) =>
    Promise.all([
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.listTasks.queryKey({projectId: task.projectId}),
      }),
      queryClient.invalidateQueries({
        queryKey: trpc.tasks.getTask.queryKey({id: task.id}),
      }),
    ]);
}
