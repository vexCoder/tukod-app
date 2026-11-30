// A task's plan through the query cache: its questions, and the changes made
// to its goals, milestones and work items. Each change puts what it did into
// the cache; a change to its work items also asks again where the task is,
// since its status follows them. Reading the board, its goals, milestones
// and work items, and watching it, is in ./board.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useRefreshTaskStatus} from './tasks';
import type {BoardWorkItem, Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {withAdded} from '../utils/plan/lists';

type TaskRef = Pick<Task, 'id' | 'projectId'>;

export function useQuestions(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.questions.listQuestions.queryOptions({taskId}),
  );
}

// Questions.

export function useAskQuestion(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.questions.askQuestion.mutationOptions({
      onSuccess: question =>
        queryClient.setQueryData(
          trpc.tasks.questions.listQuestions.queryKey({taskId}),
          old => withAdded(old, question),
        ),
    }),
  );
}

export function useAnswerQuestion(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.questions.answerQuestion.mutationOptions({
      onSuccess: answered =>
        queryClient.setQueryData(
          trpc.tasks.questions.listQuestions.queryKey({taskId}),
          old => old?.map(q => (q.number === answered.number ? answered : q)),
        ),
    }),
  );
}

// Goals.

export function useAddGoal(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.goals.addGoal.mutationOptions({
      onSuccess: goal =>
        queryClient.setQueryData(
          trpc.tasks.goals.listGoals.queryKey({taskId}),
          old => withAdded(old, goal),
        ),
    }),
  );
}

/** Its text and description, trimmed, as the backend saves them. */
export function useUpdateGoal(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.goals.updateGoal.mutationOptions({
      onSuccess: (_, {number, text, description}) =>
        queryClient.setQueryData(
          trpc.tasks.goals.listGoals.queryKey({taskId}),
          old =>
            old?.map(g =>
              g.number === number
                ? {
                    ...g,
                    ...(text !== undefined && {text: text.trim()}),
                    ...(description !== undefined && {
                      description: description.trim(),
                    }),
                  }
                : g,
            ),
        ),
    }),
  );
}

/** It goes from the plan, and from the work items that served it. */
export function useRemoveGoal(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.goals.removeGoal.mutationOptions({
      onSuccess: (_, {number}) => {
        const key = trpc.tasks.goals.listGoals.queryKey({taskId});
        const goal = queryClient
          .getQueryData(key)
          ?.find(g => g.number === number);
        queryClient.setQueryData(key, old =>
          old?.filter(g => g.number !== number),
        );
        if (!goal) return;
        queryClient.setQueryData(
          trpc.tasks.board.listWorkItems.queryKey({taskId}),
          old =>
            old?.map(item => ({
              ...item,
              goalIds: item.goalIds.filter(id => id !== goal.id),
            })),
        );
      },
    }),
  );
}

// Milestones.

export function useAddMilestone(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.milestones.addMilestone.mutationOptions({
      onSuccess: milestone =>
        queryClient.setQueryData(
          trpc.tasks.milestones.listMilestones.queryKey({taskId}),
          old => withAdded(old, milestone),
        ),
    }),
  );
}

/** Its title and description, trimmed, as the backend saves them. */
export function useUpdateMilestone(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.milestones.updateMilestone.mutationOptions({
      onSuccess: (_, {number, title, description}) =>
        queryClient.setQueryData(
          trpc.tasks.milestones.listMilestones.queryKey({taskId}),
          old =>
            old?.map(m =>
              m.number === number
                ? {
                    ...m,
                    ...(title !== undefined && {title: title.trim()}),
                    ...(description !== undefined && {
                      description: description.trim(),
                    }),
                  }
                : m,
            ),
        ),
    }),
  );
}

/** It goes from the plan; its work items stay, in no milestone. */
export function useRemoveMilestone(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.milestones.removeMilestone.mutationOptions({
      onSuccess: (_, {number}) => {
        const key = trpc.tasks.milestones.listMilestones.queryKey({taskId});
        const milestone = queryClient
          .getQueryData(key)
          ?.find(m => m.number === number);
        queryClient.setQueryData(key, old =>
          old?.filter(m => m.number !== number),
        );
        if (!milestone) return;
        queryClient.setQueryData(
          trpc.tasks.board.listWorkItems.queryKey({taskId}),
          old =>
            old?.map(item =>
              item.milestoneId === milestone.id
                ? {...item, milestoneId: null}
                : item,
            ),
        );
      },
    }),
  );
}

// Work items.

/** Changes the task's work items in the cache, as the board lists them. */
function usePatchItems(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (edit: (items: BoardWorkItem[]) => BoardWorkItem[]) => {
    queryClient.setQueryData(
      trpc.tasks.board.listWorkItems.queryKey({taskId}),
      old => (old ? edit(old) : old),
    );
    // Anything that reads them without their sessions reads them again.
    void queryClient.invalidateQueries({
      queryKey: trpc.tasks.workItems.listWorkItems.queryKey({taskId}),
    });
  };
}

/**
 * Its title and description, trimmed, and its milestone and goals, named
 * by number, as the ids the plan has for them.
 */
export function useUpdateWorkItem(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchItems(taskId);
  return useMutation(
    trpc.tasks.workItems.updateWorkItem.mutationOptions({
      onSuccess: (_, edit) => {
        const milestones = queryClient.getQueryData(
          trpc.tasks.milestones.listMilestones.queryKey({taskId}),
        );
        const goals = queryClient.getQueryData(
          trpc.tasks.goals.listGoals.queryKey({taskId}),
        );
        const milestoneId = (number: number | null) =>
          number === null
            ? null
            : (milestones?.find(m => m.number === number)?.id ?? null);
        const goalIds = (numbers: number[]) =>
          numbers.flatMap(n => goals?.find(g => g.number === n)?.id ?? []);
        patch(items =>
          items.map(item =>
            item.number === edit.number
              ? {
                  ...item,
                  ...(edit.title !== undefined && {title: edit.title.trim()}),
                  ...(edit.description !== undefined && {
                    description: edit.description.trim(),
                  }),
                  ...(edit.milestone !== undefined && {
                    milestoneId: milestoneId(edit.milestone),
                  }),
                  ...(edit.goals !== undefined && {
                    goalIds: goalIds(edit.goals),
                  }),
                }
              : item,
          ),
        );
      },
    }),
  );
}

export function useApproveWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const patch = usePatchItems(task.id);
  const refreshStatus = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.workItems.approveWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(items =>
          items.map(item =>
            item.number === number
              ? {...item, approvedAt: item.approvedAt ?? new Date()}
              : item,
          ),
        );
        return refreshStatus(task);
      },
    }),
  );
}

export function useUnapproveWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const patch = usePatchItems(task.id);
  const refreshStatus = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.workItems.unapproveWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(items =>
          items.map(item =>
            item.number === number ? {...item, approvedAt: null} : item,
          ),
        );
        return refreshStatus(task);
      },
    }),
  );
}

/** It goes, and the questions its agent asked are no longer linked to it. */
export function useRemoveWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchItems(task.id);
  const refreshStatus = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.workItems.removeWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(items => items.filter(item => item.number !== number));
        return Promise.all([
          refreshStatus(task),
          queryClient.invalidateQueries({
            queryKey: trpc.tasks.questions.listQuestions.queryKey({
              taskId: task.id,
            }),
          }),
        ]);
      },
    }),
  );
}
