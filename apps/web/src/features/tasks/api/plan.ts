// A task's plan through the query cache: its questions, goals, milestones
// and work items, and the changes made to them. Each change puts what it did
// into the cache; one to its work items also asks again what its card says.
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useMemo} from 'react';
import type {Task, TestCase, WorkItem} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {withAdded} from '../utils/task/lists';

const NONE: never[] = [];

type TaskRef = Pick<Task, 'id' | 'projectId'>;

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

/** The task's work items, in the order they are done. */
export function useWorkItems(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.workItems.listWorkItems.queryOptions({taskId}),
  );
}

export function useLabels(projectId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.projects.labels.listLabels.queryOptions({projectId}),
  );
}

export function useQuestions(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.questions.listQuestions.queryOptions({taskId}),
  );
}

/** The parts of the task's plan and the comments on its changes, those of them read so far: they are asked for, and nothing waits on them. */
export function usePlanIfRead(taskId: string | undefined) {
  const trpc = useTRPC();
  const input = {taskId: taskId ?? ''};
  const enabled = taskId !== undefined;
  const {data: questions = NONE} = useQuery({
    ...trpc.tasks.questions.listQuestions.queryOptions(input),
    enabled,
  });
  const {data: goals = NONE} = useQuery({
    ...trpc.tasks.goals.listGoals.queryOptions(input),
    enabled,
  });
  const {data: items = NONE} = useQuery({
    ...trpc.tasks.workItems.listWorkItems.queryOptions(input),
    enabled,
  });
  const {data: milestones = NONE} = useQuery({
    ...trpc.tasks.milestones.listMilestones.queryOptions(input),
    enabled,
  });
  const {data: comments = NONE} = useQuery({
    ...trpc.tasks.codeComments.listComments.queryOptions(input),
    enabled,
  });
  return useMemo(
    () => ({questions, goals, items, milestones, comments}),
    [questions, goals, items, milestones, comments],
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

/** Leaves a question for later: it stays open on the task. */
export function useSkipQuestion(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.questions.skipQuestion.mutationOptions({
      onSuccess: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.tasks.questions.listQuestions.queryKey({taskId}),
        }),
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
          trpc.tasks.workItems.listWorkItems.queryKey({taskId}),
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
          trpc.tasks.workItems.listWorkItems.queryKey({taskId}),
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

/** What the task's card counts of its work items is asked for again. */
function useRefreshCard(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({
      queryKey: trpc.tasks.board.listTasks.queryKey({
        projectId: task.projectId,
      }),
    });
}

/** Changes the task's work items in the cache. */
export function usePatchItems(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return (edit: (items: WorkItem[]) => WorkItem[]) =>
    queryClient.setQueryData(
      trpc.tasks.workItems.listWorkItems.queryKey({taskId}),
      old => (old ? edit(old) : old),
    );
}

/** A new work item, at the end of the task's. */
export function useAddWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshCard(task);
  return useMutation(
    trpc.tasks.workItems.addWorkItem.mutationOptions({
      onSuccess: item => {
        queryClient.setQueryData(
          trpc.tasks.workItems.listWorkItems.queryKey({taskId: task.id}),
          old => withAdded(old, item),
        );
        return refresh();
      },
    }),
  );
}

/**
 * Its title and description, trimmed, its labels, and its milestone and
 * goals, named by number, as the ids the plan has for them.
 */
export function useUpdateWorkItem(task: TaskRef) {
  const taskId = task.id;
  const refresh = useRefreshCard(task);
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
                  ...(edit.labelIds !== undefined && {labelIds: edit.labelIds}),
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
        return refresh();
      },
    }),
  );
}

/** It goes, and the questions its agent asked are no longer linked to it. */
export function useRemoveWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchItems(task.id);
  const refresh = useRefreshCard(task);
  return useMutation(
    trpc.tasks.workItems.removeWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(items => items.filter(item => item.number !== number));
        return Promise.all([
          refresh(),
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

// Test cases.

export function useTestCases(taskId: string, number: number) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
  );
}

/**
 * The test cases of all the task's work items, each with the number of the
 * one it is for, in the work items' order. Those still on their way are
 * left out.
 */
export function useTaskTestCases(
  taskId: string,
): Array<{item: number; test: TestCase}> {
  const trpc = useTRPC();
  const {data: items} = useWorkItems(taskId);
  const numbers = items.map(item => item.number).sort((a, b) => a - b);
  return useQueries({
    queries: numbers.map(number =>
      trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
    ),
    combine: results =>
      results.flatMap(({data = []}, at) =>
        data.map(test => ({item: numbers[at]!, test})),
      ),
  });
}

/** How many of a work item's test cases passed, once they are in. */
export function useTestCount(
  taskId: string,
  number: number,
): {passed: number; total: number} | undefined {
  const trpc = useTRPC();
  const {data} = useQuery(
    trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
  );
  if (data === undefined) return undefined;
  return {
    passed: data.filter(t => t.status === 'passed').length,
    total: data.length,
  };
}

/** A new test case, at the end of the work item's. */
export function useAddTestCase(task: TaskRef, number: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshCard(task);
  return useMutation(
    trpc.tasks.testCases.addTestCase.mutationOptions({
      onSuccess: testCase => {
        queryClient.setQueryData(
          trpc.tasks.testCases.listTestCases.queryKey({
            taskId: task.id,
            number,
          }),
          old => withAdded(old, testCase),
        );
        return refresh();
      },
    }),
  );
}
