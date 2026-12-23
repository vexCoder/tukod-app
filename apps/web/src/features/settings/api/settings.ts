// tukod's own settings through the query cache, beyond the coding agents and
// how it looks, which are in `@/api`: where tasks' folders go, and About.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useTRPC} from '@/lib/trpc';

/** Puts new tasks' folders in a folder, or back in tukod's own with `null`. */
export function useSetWorktreeRoot() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.settings.setWorktreeRoot.mutationOptions({
      onSuccess: settings =>
        queryClient.setQueryData(
          trpc.settings.getSettings.queryKey(),
          settings,
        ),
    }),
  );
}

/** The system's folder picker: the folder picked, or `null` if cancelled. */
export function usePickFolder() {
  const trpc = useTRPC();
  return useMutation(trpc.dialogs.pickFolder.mutationOptions());
}

/** tukod's version and where its database is. */
export function useAbout() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.about.about.queryOptions());
}

/** Opens Explorer with tukod's database picked. */
export function useShowDatabase() {
  const trpc = useTRPC();
  return useMutation(trpc.about.showDatabase.mutationOptions());
}
