// Making the project's chats and talking in them, through the query cache.
// Reading them, and a session's live stream, are in `@/api/sessions`.
import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Chat} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

/**
 * What a chat can change about itself: its coding agent until its first
 * message, and its mode, model, effort and auto-compact; `null` follows
 * Settings.
 */
export type ChatChanges = Partial<
  Pick<Chat, 'agent' | 'mode' | 'model' | 'effort' | 'autoCompact'>
>;

/** A new chat, at the end of the project's list. */
export function useCreateChat(projectId: string | null) {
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

/** Changes a chat's settings, which show at once in the project's list. */
export function useUpdateChat(projectId: string | null) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.sessions.updateChat.mutationOptions({
      onSuccess: (_, {sessionId, ...changes}) =>
        queryClient.setQueryData(
          trpc.sessions.listProjectSessions.queryKey({projectId}),
          old =>
            old?.map(chat =>
              chat.id === sessionId ? withChanges(chat, changes) : chat,
            ),
        ),
    }),
  );
}

/** The chat with what was given laid over it. */
function withChanges<T extends Chat>(chat: T, changes: ChatChanges): T {
  const given = Object.fromEntries(
    Object.entries(changes).filter(([, value]) => value !== undefined),
  );
  return {...chat, ...given};
}

export function useSendMessage() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.sendMessage.mutationOptions());
}

/** Stops the agent's turn, and sends it the queued message next. */
export function useSendQueuedNow() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.sendQueuedNow.mutationOptions());
}

/** Drops a queued message: the agent never gets it. */
export function useRemoveQueued() {
  const trpc = useTRPC();
  return useMutation(trpc.sessions.removeQueued.mutationOptions());
}

/** Deletes a chat, and takes it out of the project's list once it's gone. */
export function useDeleteChat(projectId: string | null) {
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
