// What the person collapsed or unfolded on a task's Changes, kept across
// restarts until the file changes again.
import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';
import {type FoldMemory, remembered} from '../../utils/changes/folds';

interface ReviewState {
  /** What was done to each file, by task id, then by where it shows and its path. */
  folds: Record<string, Record<string, FoldMemory>>;
  /** Keeps what was done to a file, as it is now. */
  remember: (
    taskId: string,
    key: string,
    fingerprint: string,
    change: Omit<FoldMemory, 'fingerprint'>,
  ) => void;
}

/** Folds on tasks' Changes, kept across restarts. */
export const useReview = create<ReviewState>()(
  persist(
    set => ({
      folds: {},
      remember: (taskId, key, fingerprint, change) =>
        set(state => {
          const task = state.folds[taskId] ?? {};
          return {
            folds: {
              ...state.folds,
              [taskId]: {
                ...task,
                [key]: remembered(task[key], fingerprint, change),
              },
            },
          };
        }),
    }),
    {
      name: 'tukod.review',
      // Through the window, so it is only in memory where there is none.
      storage: createJSONStorage(() => window.localStorage),
      partialize: state => ({folds: state.folds}),
      version: 2,
      // Before, it kept comments too, which are the task's own now.
      migrate: kept => ({folds: (kept as Pick<ReviewState, 'folds'>).folds}),
    },
  ),
);

const NO_FOLDS: Readonly<Record<string, FoldMemory>> = {};

/** What was done to the task's files. */
export function useTaskFolds(
  taskId: string,
): Readonly<Record<string, FoldMemory>> {
  return useReview(state => state.folds[taskId] ?? NO_FOLDS);
}
