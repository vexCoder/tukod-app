// A project's board through the query cache: its columns, its tasks kept
// current by the board's stream, and what the person does with a task on it.
import {
  useMutation,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useSubscription} from '@trpc/tanstack-react-query';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {changedTasks} from '../utils/board/board';
import {useRefreshTask} from './tasks';

type TaskRef = Pick<Task, 'id' | 'projectId'>;

/** The project's board: its columns, named agents and graph. `null` if it has none. */
export function useBoard(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.board.getBoard.queryOptions({projectId}));
}

/** The same, for a menu that shows before it is in. */
export function useBoardIfRead(projectId: string) {
  const trpc = useTRPC();
  return useQuery(trpc.tasks.board.getBoard.queryOptions({projectId}));
}

/** The project's tasks by number, each with everything its card says. */
export function useBoardTasks(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.tasks.board.listTasks.queryOptions({projectId}));
}

/**
 * Keeps the project's tasks current as the board tells of each change. What
 * a task's own pages show is asked for again with it: its activity, work
 * items, test cases and questions, and its diff when its work items moved
 * on. Only what is on screen is read again. `off` leaves it to another part
 * of the screen that watches the board.
 */
export function useWatchBoard(projectId: string, off = false) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const key = trpc.tasks.board.listTasks.queryKey({projectId});
  useSubscription(
    trpc.tasks.board.watchBoard.subscriptionOptions(
      {projectId},
      {
        enabled: !off,
        onData: tasks => {
          const changed = changedTasks(queryClient.getQueryData(key), tasks);
          queryClient.setQueryData(key, tasks);
          const again = (queryKey: readonly unknown[]) =>
            void queryClient.invalidateQueries({queryKey});
          again(trpc.tasks.listEvents.pathKey());
          again(trpc.tasks.workItems.listWorkItems.pathKey());
          again(trpc.tasks.testCases.listTestCases.pathKey());
          again(trpc.tasks.questions.listQuestions.pathKey());
          again(trpc.tasks.questions.listChatQuestions.pathKey());
          again(trpc.tasks.goals.listGoals.pathKey());
          again(trpc.tasks.milestones.listMilestones.pathKey());
          if (changed.length === 0) return;
          again(trpc.tasks.listTasks.queryKey({projectId}));
          again(trpc.tasks.board.answererOf.pathKey());
          for (const id of changed) {
            again(trpc.tasks.getTask.queryKey({id}));
            again(trpc.tasks.taskDiff.queryKey({id}));
          }
        },
      },
    ),
  );
}

/**
 * Moves a task to a column, by its id, as the person drags it. The card
 * goes there at once, and to wherever the board says it is once it answers:
 * back where it was, if the workflow refused it.
 */
export function useMoveTask(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const key = trpc.tasks.board.listTasks.queryKey({projectId});
  const place = (taskId: string, columnId: string | null) =>
    queryClient.setQueryData(key, old =>
      old?.map(t => (t.id === taskId ? {...t, columnId} : t)),
    );
  return useMutation(
    trpc.tasks.board.moveTask.mutationOptions({
      onMutate: async ({taskId, to}) => {
        await queryClient.cancelQueries({queryKey: key});
        const from = queryClient
          .getQueryData(key)
          ?.find(t => t.id === taskId)?.columnId;
        place(taskId, to);
        return {from: from ?? null};
      },
      onSuccess: (result, {taskId}) => place(taskId, result.columnId),
      onError: (_error, {taskId}, context) => {
        if (context) place(taskId, context.from);
      },
      onSettled: (_result, _error, {taskId}) =>
        Promise.all([
          queryClient.invalidateQueries({queryKey: key}),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.listTasks.queryKey({projectId}),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.getTask.queryKey({id: taskId}),
          }),
        ]),
    }),
  );
}

/**
 * Asks, as a drag starts, which columns would refuse the task and why, by
 * column id: `null` where it would go. Asked afresh each time, as the
 * answer changes with the board.
 */
export function useMoveChecks() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (taskId: string) =>
    queryClient.fetchQuery({
      ...trpc.tasks.board.moveChecks.queryOptions({taskId}),
      staleTime: 0,
    });
}

/** Stops one of the task's agents, or has one that stopped go on. */
export function useStopAndContinue(task: TaskRef) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  const after = {onSuccess: () => refresh()};
  return {
    stopAgent: useMutation(trpc.tasks.board.stopAgent.mutationOptions(after)),
    continueAgent: useMutation(
      trpc.tasks.board.continueAgent.mutationOptions(after),
    ),
  };
}

/** Approves a task though its folder still holds what would be lost. */
export function useApproveAnyway(task: TaskRef) {
  const trpc = useTRPC();
  const refresh = useRefreshTask(task);
  return useMutation(
    trpc.tasks.board.approveAnyway.mutationOptions({
      onSuccess: () => refresh(),
    }),
  );
}

/** The saved workflows a project can use. */
export function useWorkflowChoices() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.workflows.listWorkflows.queryOptions());
}

/** Puts the project, and each of its tasks, on another workflow. */
export function useUseWorkflow(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.board.useWorkflow.mutationOptions({
      onSuccess: () =>
        Promise.all([
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.board.getBoard.queryKey({projectId}),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.board.listTasks.queryKey({projectId}),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.listTasks.queryKey({projectId}),
          }),
          queryClient.invalidateQueries({
            queryKey: trpc.projects.pathKey(),
          }),
        ]),
    }),
  );
}
