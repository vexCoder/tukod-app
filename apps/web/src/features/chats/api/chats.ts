// Making the project's chats and talking in them, through the query cache.
// Reading them, and a session's live stream, are in `@/api/sessions`.
import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** A new chat, at the end of the project's list. */
export function useCreateChat(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.createProjectSession.mutationOptions({
      onSuccess: chat =>
        queryClient.setQueryData(
          trpc.sessions.listProjectSessions.queryKey({projectId}),
          old => (old ? [...old, chat] : [chat]),
        ),
    }),
  );
}

export function useSendMessage() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.sendMessage.mutationOptions());
}

/** Deletes a chat, and takes it out of the project's list once it's gone. */
export function useDeleteChat(projectId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.removeSession.mutationOptions({
      onSuccess: (_, {sessionId}) =>
        queryClient.setQueryData(
          trpc.sessions.listProjectSessions.queryKey({projectId}),
          old => old?.filter(chat => chat.id !== sessionId),
        ),
    }),
  );
}
