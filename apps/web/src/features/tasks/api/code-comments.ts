// The person's comments on a task's changes through the query cache, and what
// they do with them.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';
import {withAdded} from '../utils/task/lists';

/** The task's code comments, by number. */
export function useCodeComments(taskId: string) {
  const trpc = useTRPC();
  return useSuspenseQuery(
    trpc.tasks.codeComments.listComments.queryOptions({taskId}),
  );
}

export function useAddCodeComment(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.codeComments.addComment.mutationOptions({
      onSuccess: comment =>
        queryClient.setQueryData(
          trpc.tasks.codeComments.listComments.queryKey({taskId}),
          old => withAdded(old, comment),
        ),
    }),
  );
}

/** What it says now: it is open again, if it was sent or done. */
export function useEditCodeComment(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.codeComments.editComment.mutationOptions({
      onSuccess: (_, {number, text}) =>
        queryClient.setQueryData(
          trpc.tasks.codeComments.listComments.queryKey({taskId}),
          old =>
            old?.map(c =>
              c.number === number
                ? {
                    ...c,
                    text: text.trim(),
                    askedAt: null,
                    doneAt: null,
                    outcome: null,
                  }
                : c,
            ),
        ),
    }),
  );
}

export function useRemoveCodeComment(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.codeComments.removeComment.mutationOptions({
      onSuccess: (_, {number}) =>
        queryClient.setQueryData(
          trpc.tasks.codeComments.listComments.queryKey({taskId}),
          old => old?.filter(c => c.number !== number),
        ),
    }),
  );
}
