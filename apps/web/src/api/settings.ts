// tukod's own settings through the query cache, and how it looks: what
// Settings changes, and a diff's own code font.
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
  Pick<AppSettings, 'theme' | 'textSize' | 'codeFont' | 'diffFont'> & {
    reduceMotion: boolean;
  }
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
