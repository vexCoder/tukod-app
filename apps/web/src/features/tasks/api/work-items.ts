// One work item through the query cache: its test cases, its activity, and
// what the person changes on its page. Changes go into the board's list of
// work items (and the plan's) at once.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useRefreshTaskStatus} from './tasks';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {usePatchWorkItem} from './board';

type TaskRef = Pick<Task, 'id' | 'projectId'>;

export function useTestCases(taskId: string, number: number) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.testCases.listTestCases.queryOptions({taskId, number}),
  );
}

/** A new test case, at the end of the work item's. */
export function useAddTestCase(taskId: string, number: number) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.testCases.addTestCase.mutationOptions({
      onSuccess: testCase =>
        queryClient.setQueryData(
          trpc.tasks.testCases.listTestCases.queryKey({taskId, number}),
          old => [...(old ?? []), testCase],
        ),
    }),
  );
}

/**
 * Changes its title, description or tags, which show at once; its
 * milestone or goals are asked for again, since they are given by number.
 */
export function useUpdateWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const patch = usePatchWorkItem();
  return useMutation(
    trpc.tasks.workItems.updateWorkItem.mutationOptions({
      onSuccess: (
        _,
        {number, title, description, tagIds, milestone, goals},
      ) => {
        patch(task.id, number, item => ({
          ...item,
          ...(title !== undefined && {title: title.trim()}),
          ...(description !== undefined && {description}),
          ...(tagIds !== undefined && {tagIds}),
        }));
        if (milestone !== undefined || goals !== undefined) {
          return queryClient.invalidateQueries({
            queryKey: trpc.tasks.board.listWorkItems.queryKey({
              taskId: task.id,
            }),
          });
        }
      },
    }),
  );
}

/**
 * Everything logged for the work item, from every session that worked on
 * it, each with who it's from: a named agent's name, or `tukod` for its
 * story. The board's stream asks for it again as things happen.
 */
export function useWorkItemEvents(taskId: string, number: number) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.workItems.listEvents.queryOptions({taskId, number}),
  );
}

/** Removes it from the task: from the board and the plan at once. */
export function useRemoveWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const refresh = useRefreshTaskStatus();
  return useMutation(
    trpc.tasks.workItems.removeWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        queryClient.setQueryData(
          trpc.tasks.board.listWorkItems.queryKey({taskId: task.id}),
          old => old?.filter(i => i.number !== number),
        );
        queryClient.setQueryData(
          trpc.tasks.workItems.listWorkItems.queryKey({taskId: task.id}),
          old => old?.filter(i => i.number !== number),
        );
        return refresh(task);
      },
    }),
  );
}

/**
 * A comment on it: it goes in its story, and the workflow's On comment
 * added chains get it. Its activity is asked for again, to show it.
 */
export function useCommentOnWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.board.commentOnWorkItem.mutationOptions({
      onSuccess: (_, {number}) =>
        queryClient.invalidateQueries({
          queryKey: trpc.tasks.workItems.listEvents.queryKey({
            taskId: task.id,
            number,
          }),
        }),
    }),
  );
}

/** Answers a question its agent asked; the agent hears the answer. */
export function useAnswerQuestion(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.questions.answerQuestion.mutationOptions({
      onSuccess: question =>
        queryClient.setQueryData(
          trpc.tasks.questions.listQuestions.queryKey({taskId}),
          old => old?.map(q => (q.id === question.id ? question : q)),
        ),
    }),
  );
}
