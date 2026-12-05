// Workflows through the query cache: the saved ones, a workflow whole with
// what is wrong with it, the node catalog, and every change to one, which
// shows at once.
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import type {Workflow} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {
  renamed,
  withAgent,
  withAgentEdit,
  withColumn,
  withColumnAt,
  withColumnEdit,
  withNode,
  withNodeEdit,
  withoutAgent,
  withoutColumn,
  withoutNode,
  withoutWire,
  withWire,
} from '../utils/cache';

type WorkflowRecord = Workflow['workflow'];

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

/** Every kind of node, for the palette, the canvas and the inspector. */
export function useNodeTypes() {
  const trpc = useTRPC();
  return useSuspenseQuery({
    ...trpc.workflows.nodeTypes.queryOptions(),
    staleTime: Number.POSITIVE_INFINITY,
  });
}

/** What a Send tells its agent, in the three parts it gets, as written. */
export function usePreviewSend(workflowId: string, nodeId: string | null) {
  const trpc = useTRPC();
  return useQuery({
    ...trpc.workflows.previewSend.queryOptions({
      workflowId,
      nodeId: nodeId ?? '',
    }),
    enabled: nodeId !== null,
  });
}

/** What is wrong with the workflow, errors first; none while it loads. */
export function useProblems(id: string) {
  const trpc = useTRPC();
  return useQuery(trpc.workflows.problems.queryOptions({id}));
}

/** How many nodes each of these workflows has, once known. */
export function useNodeCounts(ids: readonly string[]): Map<string, number> {
  const trpc = useTRPC();
  const wholes = useQueries({
    queries: ids.map(id => trpc.workflows.getWorkflow.queryOptions({id})),
  });
  const counts = new Map<string, number>();
  for (const whole of wholes) {
    if (whole.data) counts.set(whole.data.workflow.id, whole.data.nodes.length);
  }
  return counts;
}

/** Puts a new saved workflow in the list. */
function useRememberWorkflow() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (made: WorkflowRecord) => {
    const workflow = {...made, usedBy: 0};
    queryClient.setQueryData(trpc.workflows.listWorkflows.queryKey(), old =>
      old ? [...old, workflow] : [workflow],
    );
  };
}

/** A new saved workflow, with only its Start and End. */
export function useCreateWorkflow() {
  const trpc = useTRPC();
  const remember = useRememberWorkflow();
  return useMutation(
    trpc.workflows.createWorkflow.mutationOptions({onSuccess: remember}),
  );
}

/** A saved copy of a saved workflow, named "<name> copy". */
export function useDuplicateWorkflow() {
  const trpc = useTRPC();
  const remember = useRememberWorkflow();
  return useMutation(
    trpc.workflows.duplicateWorkflow.mutationOptions({onSuccess: remember}),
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
 * Reads the workflows again when one changes other than from its editor, as
 * when a chat changes it.
 */
export function useWorkflowChanges() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  useSubscription(
    trpc.workflows.watchChanges.subscriptionOptions(undefined, {
      onData: () =>
        void queryClient.invalidateQueries({
          queryKey: trpc.workflows.pathKey(),
        }),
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

/**
 * Changes the workflow wherever the cache keeps it: on its own, and as its
 * task's board. What is wrong with it is asked again.
 */
function usePatchWorkflow(workflow: WorkflowRecord) {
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
    void queryClient.invalidateQueries({
      queryKey: trpc.workflows.problems.queryKey({id: workflow.id}),
    });
  };
}

/**
 * Keeps the workflow as the cache has it now, on its own and on its task's
 * board, and gives back a way to put it back, for a change that is shown
 * before it is saved and then refused.
 */
function useKeepWorkflow(workflow: WorkflowRecord) {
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

export function useAddColumn(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.addColumn.mutationOptions({
      onSuccess: column => patch(old => withColumn(old, column)),
    }),
  );
}

export function useUpdateColumn(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  const keep = useKeepWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.updateColumn.mutationOptions({
      onMutate: async ({id, ...edit}) => {
        const putBack = await keep();
        patch(old => withColumnEdit(old, id, edit));
        return {putBack};
      },
      onError: (_error, _edit, kept) => kept?.putBack(),
    }),
  );
}

/** Puts a column at place `to`, 1 being the left end: shown at once, put back if refused. */
export function useMoveColumn(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  const keep = useKeepWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.moveColumn.mutationOptions({
      onMutate: async ({id, to}) => {
        const putBack = await keep();
        patch(old => withColumnAt(old, id, to));
        return {putBack};
      },
      onError: (_error, _move, kept) => kept?.putBack(),
    }),
  );
}

export function useRemoveColumn(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.columns.removeColumn.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutColumn(old, id)),
    }),
  );
}

export function useAddAgent(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.agents.addAgent.mutationOptions({
      onSuccess: agent => patch(old => withAgent(old, agent)),
    }),
  );
}

export function useUpdateAgent(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.agents.updateAgent.mutationOptions({
      onSuccess: (_, {id, ...edit}) =>
        patch(old => withAgentEdit(old, id, edit)),
    }),
  );
}

export function useRemoveAgent(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.agents.removeAgent.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutAgent(old, id)),
    }),
  );
}

export function useAddNode(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.nodes.addNode.mutationOptions({
      onSuccess: node => patch(old => withNode(old, node)),
    }),
  );
}

/**
 * Moves a node or changes its settings: shown at once, put back if refused.
 * What its Sends tell their agents, and what is wrong with the workflow,
 * are asked again once the backend has it.
 */
export function useUpdateNode(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchWorkflow(workflow);
  const keep = useKeepWorkflow(workflow);
  return useMutation(
    trpc.workflows.nodes.updateNode.mutationOptions({
      onMutate: async ({id, ...edit}) => {
        const putBack = await keep();
        patch(old => withNodeEdit(old, id, edit));
        return {putBack};
      },
      onError: (_error, _edit, kept) => kept?.putBack(),
      // What is wrong with it is asked again once the backend has the edit too.
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.workflows.previewSend.queryKey({
              workflowId: workflow.id,
            }),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.workflows.problems.queryKey({id: workflow.id}),
          }),
        ]),
    }),
  );
}

export function useRemoveNode(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.nodes.removeNode.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutNode(old, id)),
    }),
  );
}

export function useAddWire(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.wires.addWire.mutationOptions({
      onSuccess: wire => patch(old => withWire(old, wire)),
    }),
  );
}

export function useRemoveWire(workflow: WorkflowRecord) {
  const trpc = useTRPC();
  const patch = usePatchWorkflow(workflow);
  return useMutation(
    trpc.workflows.wires.removeWire.mutationOptions({
      onSuccess: (_, {id}) => patch(old => withoutWire(old, id)),
    }),
  );
}
