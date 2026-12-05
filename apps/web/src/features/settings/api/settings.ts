// tukod's own settings through the query cache, beyond the coding agents,
// which are in `@/api/coding-agents`: how it looks, where tasks' folders
// go, and About.
import {
  useMutation,
  useQueryClient,
  useSuspenseQuery,
} from '@tanstack/react-query';
import {useCallback} from 'react';
import {flushSync} from 'react-dom';
import type {AppSettings} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';

/** What changes how tukod looks; what isn't given stays. */
export type LookChanges = Partial<
  Pick<AppSettings, 'theme' | 'textSize'> & {reduceMotion: boolean}
>;

/** tukod's settings, each as set or its default. */
export function useSettings() {
  const trpc = useTRPC();
  return useSuspenseQuery(trpc.settings.getSettings.queryOptions());
}

/**
 * Changes how tukod looks. The change shows at once, inside `show` (as a
 * cross-fade), then is saved; a refused one goes back to what is saved.
 */
export function useUpdateLook() {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation(
    trpc.settings.updateLook.mutationOptions({
      onError: () =>
        queryClient.invalidateQueries({
          queryKey: trpc.settings.getSettings.queryKey(),
        }),
    }),
  );
  return useCallback(
    async (
      changes: LookChanges,
      show: (change: () => void) => Promise<void> = async change => change(),
    ): Promise<void> => {
      // The window takes the look as the cache changes, so it changes now,
      // inside `show`, rather than on React's next render; and it is saved
      // only once shown, so a refusal always comes after.
      await show(() =>
        flushSync(() =>
          queryClient.setQueryData(
            trpc.settings.getSettings.queryKey(),
            settings =>
              settings === undefined ? settings : {...settings, ...changes},
          ),
        ),
      );
      await mutateAsync(changes);
    },
    [mutateAsync, queryClient, trpc],
  );
}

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
