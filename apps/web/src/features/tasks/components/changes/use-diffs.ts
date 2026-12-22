// A task's diff, through the query cache: everything it changed since it
// started, each line with the work items that changed it. The board's stream
// asks for it again as the task moves on, and it is asked again every few
// seconds while an agent works, so it follows it live.
import {useQuery} from '@tanstack/react-query';
import {useMemo} from 'react';
import {messageOf} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {parsePatch, withSizes} from '../../utils/changes/patch';
import {
  type DiffBase,
  type OwnedFile,
  withOwners,
} from '../../utils/changes/views';

/** How often the diff is asked again while an agent works, in ms. */
export const LIVE_EVERY = 5000;

export interface TaskChanges {
  /** Whether it has answered once, so there is something to show. */
  loaded: boolean;
  files: OwnedFile[];
  /** Where it starts; `null` until it comes, or with nothing to diff. */
  base: DiffBase | null;
  /** Why it couldn't be read, if it couldn't. */
  failure: string | null;
}

/** The task's diff, kept current; `working` while one of its agents works. */
export function useTaskChanges(taskId: string, working: boolean): TaskChanges {
  const trpc = useTRPC();
  const {data, error} = useQuery(
    trpc.tasks.taskDiff.queryOptions(
      {id: taskId},
      {refetchInterval: working ? LIVE_EVERY : false},
    ),
  );
  const files = useMemo(
    () =>
      data
        ? withOwners(
            withSizes(parsePatch(data.patch), data.binaries),
            data.files,
          )
        : [],
    [data],
  );
  return {
    loaded: data !== undefined || error !== null,
    files,
    base: data?.base ?? null,
    failure: error ? messageOf(error) : null,
  };
}
