// The files sent with messages and comments, in chats and on tasks.
import {useMutation} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** Keeps a copy of a file to send, and says where it is. */
export function useKeepSentFile() {
  const trpc = useTRPC();
  return useMutation(trpc.sentFiles.keep.mutationOptions());
}

/** Lets go of a copy that isn't sent after all. */
export function useDropSentFile() {
  const trpc = useTRPC();
  return useMutation(trpc.sentFiles.drop.mutationOptions());
}

/** Opens Explorer with a sent file picked. */
export function useShowSentFile() {
  const trpc = useTRPC();
  return useMutation(trpc.sentFiles.show.mutationOptions());
}
