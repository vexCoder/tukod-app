// One work item through the query cache: its test cases, and what the person
// changes on its page. Changes go into the board's list of work items (and
// the plan's) at once; its approval also asks for the task's status again.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {usePatchWorkItem} from '@/features/board/api/board';
import {useRefreshTaskStatus} from '@/features/tasks/api/tasks';
import type {Task} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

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

/** Approves it, or takes its approval back: the task's status may follow. */
export function useApproval(task: TaskRef) {
  const trpc = useTRPC();
  const patch = usePatchWorkItem();
  const refresh = useRefreshTaskStatus();
  const approve = useMutation(
    trpc.tasks.workItems.approveWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(task.id, number, item => ({...item, approvedAt: new Date()}));
        return refresh(task);
      },
    }),
  );
  const unapprove = useMutation(
    trpc.tasks.workItems.unapproveWorkItem.mutationOptions({
      onSuccess: (_, {number}) => {
        patch(task.id, number, item => ({...item, approvedAt: null}));
        return refresh(task);
      },
    }),
  );
  return {approve, unapprove};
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
 * A comment to the agent working on it now, stopping the turn it is on. A
 * session made for it joins the work item's, so its stream is heard.
 */
export function useCommentOnWorkItem(task: TaskRef) {
  const trpc = useTRPC();
  const patch = usePatchWorkItem();
  return useMutation(
    trpc.tasks.board.commentOnWorkItem.mutationOptions({
      onSuccess: (session, {number}) =>
        patch(task.id, number, item =>
          item.sessions.some(s => s.id === session.id)
            ? item
            : {...item, sessions: [...item.sessions, session]},
        ),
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
