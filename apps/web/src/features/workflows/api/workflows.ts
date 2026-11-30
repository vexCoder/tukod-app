// Workflows through the query cache: the saved ones and the task boards, a
// workflow whole, and every change to one, which shows at once. A task's
// board is a workflow too, so its changes reach the board's own cache.
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useProjects} from '@/api/projects';
import type {Task, Workflow} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {isActive} from '@/utils/task-status';
import {
  renamed,
  withColumn,
  withColumnEdit,
  withoutColumn,
  withoutTransition,
  withTransition,
  withTransitionEdit,
} from '../utils/cache';

/** The saved workflows tasks pick from, oldest first. */
export function useWorkflows() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.workflows.listWorkflows.queryOptions());
}

/** A saved workflow or a task's board, whole. */
export function useWorkflow(id: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.workflows.getWorkflow.queryOptions({id}));
}

/** How many columns each of these workflows has, once known. */
export function useColumnCounts(ids: readonly string[]): Map<string, number> {
  const trpc = useTRPC();
  const wholes = useQueries({
    queries: ids.map(id => trpc.workflows.getWorkflow.queryOptions({id})),
  });
  const counts = new Map<string, number>();
  for (const whole of wholes) {
    if (whole.data)
      counts.set(whole.data.workflow.id, whole.data.columns.length);
  }
  return counts;
}

/** An active task's board, as the sidebar lists it. */
export interface TaskBoard {
  task: Task;
  workflowId: string;
  columns: number;
}

/** The boards of every project's active tasks, project by project, as they load. */
export function useTaskBoards(): TaskBoard[] {
  const trpc = useTRPC();
  const {data: projects} = useProjects();
  const lists = useQueries({
    queries: projects.map(p =>
      trpc.tasks.listTasks.queryOptions({projectId: p.id}),
    ),
  });
  const tasks = lists.flatMap(list => list.data ?? []).filter(isActive);
  const boards = useQueries({
    queries: tasks.map(t =>
      trpc.tasks.board.getBoard.queryOptions({taskId: t.id}),
    ),
  });
  return tasks.flatMap((task, at) => {
    const board = boards[at]?.data;
    return board
      ? [{task, workflowId: board.workflow.id, columns: board.columns.length}]
      : [];
  });
}

/** The task a board is for, once loaded; none for a saved workflow. */
export function useBoardTask(taskId: string | null) {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.tasks.getTask.queryOptions({id: taskId ?? ''}),
    enabled: taskId !== null,
  });
}

/** Puts a new saved workflow in the list, and in its own place in the cache. */
function useRememberWorkflow() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (workflow: Workflow['workflow'], whole?: Workflow) => {
    queryClient.setQueryData(trpc.workflows.listWorkflows.queryKey(), old =>
      old ? [...old, workflow] : [workflow],
    );
    if (whole) {
      queryClient.setQueryData(
        trpc.workflows.getWorkflow.queryKey({id: workflow.id}),
        whole,
      );
    }
  };
}

/** A new saved workflow, with no columns yet. */
export function useCreateWorkflow() {
  const trpc = useTRPC();
  const remember = useRememberWorkflow();
  return useMutation(
    trpc.workflows.createWorkflow.mutationOptions({
      onSuccess: workflow =>
        remember(workflow, {workflow, columns: [], transitions: []}),
    }),
  );
}

/** A copy of a task's board, saved as a new workflow. */
export function useSaveBoardAsWorkflow() {
  const trpc = useTRPC();
  const remember = useRememberWorkflow();
  return useMutation(
    trpc.tasks.board.saveAsWorkflow.mutationOptions({
      onSuccess: workflow => remember(workflow),
    }),
  );
}

export function useRenameWorkflow() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.workflows.renameWorkflow.mutationOptions({
      onSuccess: (_, {id, name}) => {
        queryClient.setQueryData(trpc.workflows.listWorkflows.queryKey(), old =>
          old?.map(w => (w.id === id ? {...w, name: name.trim()} : w)),
        );
        queryClient.setQueryData(
          trpc.workflows.getWorkflow.queryKey({id}),
          old => (old ? renamed(old, name) : old),
        );
      },
    }),
  );
}

/**
 * Removes a saved workflow from the list. The screen showing it moves away
 * before it forgets the workflow itself, so nothing asks for it again.
 */
export function useRemoveWorkflow() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.workflows.removeWorkflow.mutationOptions({
      onSuccess: (_, {id}) =>
        queryClient.setQueryData(trpc.workflows.listWorkflows.queryKey(), old =>
          old?.filter(w => w.id !== id),
        ),
    }),
  );
}

/** Forgets a removed workflow, once nothing shows it. */
export function useForgetWorkflow() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (id: string) =>
    queryClient.removeQueries({
      queryKey: trpc.workflows.getWorkflow.queryKey({id}),
    });
}

/** Changes the workflow wherever the cache keeps it: on its own, and as its task's board. */
function usePatchWorkflow(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (edit: (old: Workflow) => Workflow) => {
    queryClient.setQueryData(
      trpc.workflows.getWorkflow.queryKey({id: workflow.id}),
      old => (old ? edit(old) : old),
    );
    if (workflow.taskId !== null) {
      queryClient.setQueryData(
        trpc.tasks.board.getBoard.queryKey({taskId: workflow.taskId}),
        old => (old ? edit(old) : old),
      );
    }
  };
}

/**
 * Keeps the workflow as the cache has it now, on its own and on its task's
 * board, and gives back a way to put it back, for a change that is shown
 * before it is saved and then refused.
 */
function useKeepWorkflow(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return async () => {
    const own = trpc.workflows.getWorkflow.queryKey({id: workflow.id});
    const board =
      workflow.taskId === null
        ? null
        : trpc.tasks.board.getBoard.queryKey({taskId: workflow.taskId});
    await queryClient.cancelQueries({queryKey: own});
    if (board) await queryClient.cancelQueries({queryKey: board});
    const ownBefore = queryClient.getQueryData(own);
    const boardBefore = board ? queryClient.getQueryData(board) : undefined;
    return () => {
      queryClient.setQueryData(own, ownBefore);
      if (board) queryClient.setQueryData(board, boardBefore);
    };
  };
}

export function useAddColumn(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.addColumn.mutationOptions({
      onSuccess: column => patch(old => withColumn(old, column)),
    }),
  );
}

export function useUpdateColumn(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  const keep = useKeepWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.updateColumn.mutationOptions({
      // The edit shows at once, as the field asks; a refusal puts the
      // column back as it was.
      onMutate: async ({id, ...edit}) => {
        const putBack = await keep();
        patch(old => withColumnEdit(old, id, edit));
        return {putBack};
      },
      onError: (_error, _edit, kept) => kept?.putBack(),
    }),
  );
}

export function useRemoveColumn(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.removeColumn.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutColumn(old, id)),
    }),
  );
}

export function useAddTransition(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.transitions.addTransition.mutationOptions({
      onSuccess: transition => patch(old => withTransition(old, transition)),
    }),
  );
}

export function useUpdateTransition(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  const keep = useKeepWorkflow(workflow);
  return useMutation(
    trpc.workflows.transitions.updateTransition.mutationOptions({
      // The edit shows at once, as the field asks; a refusal puts the
      // transition back as it was.
      onMutate: async ({id, ...edit}) => {
        const putBack = await keep();
        patch(old => withTransitionEdit(old, id, edit));
        return {putBack};
      },
      onError: (_error, _edit, kept) => kept?.putBack(),
    }),
  );
}

export function useRemoveTransition(workflow: Workflow['workflow']) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.transitions.removeTransition.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutTransition(old, id)),
    }),
  );
}
