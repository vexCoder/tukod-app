// A task's board through the query cache: its columns, its work items kept
// current by the board's stream, and the moves, starts and new work items
// made on it. A task's status follows from its work items, so what moves
// them asks for the task again.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import {useRefreshTaskStatus} from '@/features/tasks/api/tasks';
import type {BoardWorkItem, Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

/** The task's board: its columns and transitions. `null` if it has none. */
export function useBoard(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.board.getBoard.queryOptions({taskId}));
}

/**
 * The task's work items with their sessions, kept current by the board's
 * stream: each time one is added, edited, moved or removed, or one of its
 * agents starts or stops, the stream's list replaces the cache's. When one
 * moved or its approval changed, the task's status is asked for again.
 */
export function useBoardItems(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  const key = trpc.tasks.board.listWorkItems.queryKey({taskId: task.id});
  const query = useSuspenseQuery(
    trpc.tasks.board.listWorkItems.queryOptions({taskId: task.id}),
  );
  useSubscription(
    trpc.tasks.board.watchBoard.subscriptionOptions(
      {taskId: task.id},
      {
        onData: items => {
          const before = queryClient.getQueryData(key) ?? [];
          queryClient.setQueryData(key, items);
          // What its agents marked shows on the cards' test counts.
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.testCases.pathKey(),
          });
          if (moved(before, items)) void refresh(task);
        },
      },
    ),
  );
  return query;
}

/** Whether a work item came or went, moved, or had its approval change. */
function moved(
  before: readonly BoardWorkItem[],
  after: readonly BoardWorkItem[],
): boolean {
  const where = (items: readonly BoardWorkItem[]) =>
    items.map(i => `${i.id}:${i.columnId}:${i.approvedAt === null}`).join('|');
  return where(before) !== where(after);
}

export function useMilestones(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.milestones.listMilestones.queryOptions({taskId}),
  );
}

export function useGoals(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.goals.listGoals.queryOptions({taskId}));
}

export function useTags(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.tags.listTags.queryOptions({projectId}),
  );
}

/** A work item's test cases, once they come: the board shows its cards first. */
export function useTestCasesIfLoaded(taskId: string, number: number) {
  const trpc = useTRPC();
  return useQuery(
    trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
  );
}

/** Changes one work item wherever the cache keeps the task's work items. */
export function usePatchWorkItem() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (
    taskId: string,
    number: number,
    edit: (item: BoardWorkItem) => BoardWorkItem,
  ) => {
    queryClient.setQueryData(
      trpc.tasks.board.listWorkItems.queryKey({taskId}),
      old => old?.map(i => (i.number === number ? edit(i) : i)),
    );
    queryClient.setQueryData(
      trpc.tasks.workItems.listWorkItems.queryKey({taskId}),
      old =>
        old?.map(i => {
          if (i.number !== number) return i;
          const {sessions: _sessions, ...changed} = edit({...i, sessions: []});
          return changed;
        }),
    );
  };
}

/**
 * Moves a work item along a transition the person takes. The card goes to
 * the transition's column at once, and to wherever the board says it is
 * once it answers: back where it was, if a check refused it.
 */
export function useMoveWorkItem(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchWorkItem();
  const refresh = useRefreshTaskStatus();
  const key = trpc.tasks.board.listWorkItems.queryKey({taskId: task.id});
  return useMutation(
    trpc.tasks.board.moveWorkItem.mutationOptions({
      onMutate: async ({number, transitionId}) => {
        await queryClient.cancelQueries({queryKey: key});
        const before = queryClient.getQueryData(key);
        const to = queryClient
          .getQueryData(trpc.tasks.board.getBoard.queryKey({taskId: task.id}))
          ?.transitions.find(t => t.id === transitionId)?.toColumnId;
        if (to !== undefined) {
          patch(task.id, number, item => ({...item, columnId: to}));
        }
        return {before};
      },
      onSuccess: (result, {number}) =>
        patch(task.id, number, item => ({...item, columnId: result.columnId})),
      onError: (_error, _move, context) => {
        if (context?.before) queryClient.setQueryData(key, context.before);
      },
      onSettled: () => refresh(task),
    }),
  );
}

/** Starts the work items not started yet, as the window bar's Start does. */
export function useStartWorkItems(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.board.startWorkItems.mutationOptions({
      onSettled: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.board.listWorkItems.queryKey({
              taskId: task.id,
            }),
          }),
          refresh(task),
        ]),
    }),
  );
}

/** A new work item, at the end of the task's, in its first column. */
export function useAddWorkItem(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.workItems.addWorkItem.mutationOptions({
      onSuccess: item => {
        // The board's stream may have brought it already.
        queryClient.setQueryData(
          trpc.tasks.board.listWorkItems.queryKey({taskId: task.id}),
          old =>
            old?.some(i => i.id === item.id)
              ? old
              : [...(old ?? []), {...item, sessions: []}],
        );
        queryClient.setQueryData(
          trpc.tasks.workItems.listWorkItems.queryKey({taskId: task.id}),
          old =>
            old && !old.some(i => i.id === item.id) ? [...old, item] : old,
        );
        return refresh(task);
      },
    }),
  );
}
