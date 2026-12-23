// The questions a chat asked, through the query cache, and answering them
// there: it hears them together once none waits.
import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {useEffect} from 'react';
import type {ChatQuestion, SessionEvent} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

/** What of a chat's log may have changed its questions. */
const CHANGES: ReadonlySet<string> = new Set([
  'question_asked',
  'question_answered',
  'prompt',
  'tool_update',
  'stop',
]);

/** What the chat asked that the person still has in front of them, read again as its log goes on. */
export function useChatQuestions(
  sessionId: string,
  events: readonly SessionEvent[],
): readonly ChatQuestion[] {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const {data} = useQuery(
    trpc.tasks.questions.listChatQuestions.queryOptions({sessionId}),
  );
  const last = events.findLast(({type}) => CHANGES.has(type))?.id;
  useEffect(() => {
    if (last === undefined) return;
    void queryClient.invalidateQueries({
      queryKey: trpc.tasks.questions.listChatQuestions.queryKey({sessionId}),
    });
  }, [last, sessionId, queryClient, trpc]);
  return data ?? [];
}

/** Reads again every place a question shows, once one was answered or skipped. */
function useRefreshQuestions() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return () =>
    queryClient.invalidateQueries({queryKey: trpc.tasks.questions.pathKey()});
}

export function useAnswerInChat() {
  const trpc = useTRPC();
  return useMutation(
    trpc.tasks.questions.answerQuestion.mutationOptions({
      onSuccess: useRefreshQuestions(),
    }),
  );
}

export function useSkipQuestion() {
  const trpc = useTRPC();
  return useMutation(
    trpc.tasks.questions.skipQuestion.mutationOptions({
      onSuccess: useRefreshQuestions(),
    }),
  );
}
