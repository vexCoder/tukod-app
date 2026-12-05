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
import {useRefreshTaskStatus} from './tasks';
import type {BoardWorkItem, Task, WorkItem} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {movedOn} from '../utils/list/progress';
import {turnEnded} from '../utils/plan/work-items';

/**
 * A work item as the board lists it, before the board says more: no
 * sessions, nothing failed, no test cases, and what a stopped loop holds.
 */
function onBoard(item: WorkItem): BoardWorkItem {
  return {
    ...item,
    sessions: [],
    failure: null,
    tests: {passed: 0, total: 0},
    held: item.heldSend,
  };
}

/** The task's board: its columns, named agents and graph. `null` if it has none. */
export function useBoard(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.board.getBoard.queryOptions({taskId}));
}

/**
 * What is wrong with the task's workflow, errors first; `undefined` while
 * it is checked. A Start shows only once it is known to have no errors.
 */
export function useWorkflowProblems(workflowId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.workflows.problems.queryOptions({id: workflowId}));
}

/** The task's work items, each with its sessions, failure, test counts and held loop. */
export function useBoardItems(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.board.listWorkItems.queryOptions({taskId}),
  );
}

/**
 * Keeps the task's work items current as the board tells of each change: one
 * added, edited, moved or removed, its test cases changed, or one of its
 * agents starting or stopping. What its agents marked shows in a work item's
 * own test cases, and what was logged for it in its activity; when one
 * moves, where the task is is asked again; when one of its agents ends a
 * turn, so are the questions it may have asked.
 */
export function useWatchBoard(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  const key = trpc.tasks.board.listWorkItems.queryKey({taskId: task.id});
  useSubscription(
    trpc.tasks.board.watchBoard.subscriptionOptions(
      {taskId: task.id},
      {
        onData: items => {
          const before = queryClient.getQueryData(key);
          queryClient.setQueryData(key, items);
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.testCases.pathKey(),
          });
          void queryClient.invalidateQueries({
            queryKey: trpc.tasks.workItems.listEvents.pathKey(),
          });
          if (!before) return;
          if (movedOn(before, items)) void refresh(task);
          if (turnEnded(before, items)) {
            void queryClient.invalidateQueries({
              queryKey: trpc.tasks.questions.listQuestions.queryKey({
                taskId: task.id,
              }),
            });
          }
        },
      },
    ),
  );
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
          const {
            sessions: _sessions,
            failure: _failure,
            tests: _tests,
            held,
            ...changed
          } = edit(onBoard(i));
          return {...changed, heldSend: held};
        }),
    );
  };
}

/**
 * Moves a work item to a column, by its id, as the person drags it. The
 * card goes there at once, and to wherever the board says it is once it
 * answers: back where it was, if the workflow refused it.
 */
export function useMoveWorkItem(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchWorkItem();
  const refresh = useRefreshTaskStatus();
  const key = trpc.tasks.board.listWorkItems.queryKey({taskId: task.id});
  return useMutation(
    trpc.tasks.board.moveWorkItem.mutationOptions({
      onMutate: async ({number, to}) => {
        await queryClient.cancelQueries({queryKey: key});
        const before = queryClient.getQueryData(key);
        patch(task.id, number, item => ({...item, columnId: to}));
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

/**
 * Asks, as a drag starts, which columns would refuse the work item and
 * why, by column id: `null` where it would go. Asked afresh each time, as
 * the answer changes with the board.
 */
export function useMoveChecks(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (number: number) =>
    queryClient.fetchQuery({
      ...trpc.tasks.board.moveChecks.queryOptions({taskId, number}),
      staleTime: 0,
    });
}

/**
 * What to do with a loop the workflow stopped: keep going sends what it held
 * back, stop here drops it. Either way it is no longer held at once.
 */
export function useHeldLoop(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const patch = usePatchWorkItem();
  const release = (_: unknown, {number}: {number: number}) =>
    patch(task.id, number, item => ({...item, held: null}));
  const keepGoing = useMutation(
    trpc.tasks.board.keepGoing.mutationOptions({onSuccess: release}),
  );
  const stopHere = useMutation(
    trpc.tasks.board.stopHere.mutationOptions({onSuccess: release}),
  );
  return {keepGoing, stopHere};
}

/** Starts work items now, as a work item page's Start does. */
export function useStartWorkItems(task: Pick<Task, 'id' | 'projectId'>) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.board.startWorkItems.mutationOptions({
      // A start the backend refused changed nothing, so only one that went
      // through asks again.
      onSuccess: () =>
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
              : [...(old ?? []), onBoard(item)],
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
