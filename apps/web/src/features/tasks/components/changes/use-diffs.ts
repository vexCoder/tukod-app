// The diffs a task's Changes and a work item's page show, from its folders'
// snapshots, through the query cache: the whole task's (its combined folder
// from where it started) and each work item's own. They are asked again
// whenever the board says a work item or one of its agents changed, and
// every few seconds while an agent works, so they follow it live. A binary
// file's sizes come with each diff, apart from its patch.
import {
  useMutation,
  useQueries,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {useEffect, useMemo, useRef} from 'react';
import {type BoardWorkItem, type FolderDiff, messageOf} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {type PatchFile, parsePatch, withSizes} from '../../utils/changes/patch';
import type {DiffBase} from '../../utils/changes/views';

/** How often a diff is asked again while an agent works on it, in ms. */
export const LIVE_EVERY = 5000;

/** Whether one of the work item's agents is working on it now. */
export function isWorking(item: Pick<BoardWorkItem, 'sessions'>): boolean {
  return item.sessions.some(s => s.status === 'working');
}

/** Whether `now` has been true, on this render or any before. */
function useOnce(now: boolean): boolean {
  const was = useRef(false);
  if (now) was.current = true;
  return was.current;
}

/**
 * Each diff read once into its files, its binary ones with their sizes: the
 * same diff gives the same files.
 */
function useParsed(): (diff: FolderDiff | undefined) => PatchFile[] {
  const cache = useRef(new Map<string, PatchFile[]>());
  const used = new Set<string>();
  useEffect(() => {
    // Only what this render read is kept for the next.
    for (const key of cache.current.keys()) {
      if (!used.has(key)) cache.current.delete(key);
    }
  });
  return diff => {
    const patch = diff?.patch ?? '';
    const binaries = diff?.binaries ?? [];
    const key = JSON.stringify([patch, binaries]);
    used.add(key);
    const known = cache.current.get(key);
    if (known) return known;
    const files = withSizes(parsePatch(patch), binaries);
    cache.current.set(key, files);
    return files;
  };
}

/**
 * Asks for the diffs again when the board says the task's work items
 * changed: a work item's own when it, or one of its sessions, changed, and
 * with `whole`, the whole task's whenever any did. Not on first show.
 */
function useRequery(
  taskId: string,
  items: readonly BoardWorkItem[],
  {whole}: {whole: boolean},
): void {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const last = useRef(items);
  useEffect(() => {
    const before = last.current;
    last.current = items;
    // The board keeps a work item that didn't change as it was.
    const changed = items.filter(item => !before.includes(item));
    if (changed.length === 0 && before.length === items.length) return;
    if (whole) {
      void queryClient.invalidateQueries({
        queryKey: trpc.tasks.taskDiff.queryKey({id: taskId}),
      });
    }
    for (const item of changed) {
      void queryClient.invalidateQueries({
        queryKey: trpc.tasks.workItems.itemDiff.queryKey({
          taskId,
          number: item.number,
        }),
      });
    }
  }, [items, taskId, whole, trpc, queryClient]);
}

export interface TaskDiffs {
  /**
   * Whether every diff has answered once, so there is something to show.
   * Stays so: a work item added later counts as unchanged until its own
   * comes.
   */
  loaded: boolean;
  /** The whole task's files. */
  whole: PatchFile[];
  /** Where the whole task's diff starts; `null` until it comes, or with nothing to diff. */
  base: DiffBase | null;
  /** Each work item's own files, by number, in the order given; none until they come. */
  items: ReadonlyMap<number, PatchFile[]>;
  /** What couldn't be read, if anything. */
  failure: string | null;
}

/** The whole task's diff and each work item's own, kept current. */
export function useTaskDiffs(
  taskId: string,
  items: readonly BoardWorkItem[],
): TaskDiffs {
  const trpc = useTRPC();
  const parsed = useParsed();
  useRequery(taskId, items, {whole: true});
  const [whole, ...own] = useQueries({
    queries: [
      trpc.tasks.taskDiff.queryOptions(
        {id: taskId},
        {refetchInterval: items.some(isWorking) ? LIVE_EVERY : false},
      ),
      ...items.map(item =>
        trpc.tasks.workItems.itemDiff.queryOptions(
          {taskId, number: item.number},
          {refetchInterval: isWorking(item) ? LIVE_EVERY : false},
        ),
      ),
    ],
  });
  const failed = [whole, ...own].find(q => q?.error);
  return {
    loaded: useOnce(
      [whole, ...own].every(q => q?.data !== undefined || q?.error),
    ),
    whole: parsed(whole?.data),
    base: whole?.data?.base ?? null,
    items: new Map(
      items.map((item, at) => [item.number, parsed(own[at]?.data)]),
    ),
    failure: failed?.error ? messageOf(failed.error) : null,
  };
}

/** One work item's own diff, kept current; `null` until it comes. */
export function useItemDiff(
  taskId: string,
  item: BoardWorkItem,
): PatchFile[] | null {
  const trpc = useTRPC();
  const parsed = useParsed();
  useRequery(
    taskId,
    useMemo(() => [item], [item]),
    {whole: false},
  );
  const {data} = useQuery(
    trpc.tasks.workItems.itemDiff.queryOptions(
      {taskId, number: item.number},
      {refetchInterval: isWorking(item) ? LIVE_EVERY : false},
    ),
  );
  return data === undefined ? null : parsed(data);
}

/**
 * Sends review notes to a work item's agent, as a comment on it; its
 * comments are asked for again.
 */
export function useSendReview(taskId: string) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  return useMutation(
    trpc.tasks.board.commentOnWorkItem.mutationOptions({
      onSuccess: (_, {number}) =>
        queryClient.invalidateQueries({
          queryKey: trpc.tasks.workItems.listEvents.queryKey({taskId, number}),
        }),
    }),
  );
}
