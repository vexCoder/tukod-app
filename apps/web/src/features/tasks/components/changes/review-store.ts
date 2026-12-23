// What the person keeps on a task's Changes, across restarts: their review
// notes, drafts until sent, and what they collapsed or unfolded, until the
// file changes again.
import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';
import {type FoldMemory, remembered} from '../../utils/changes/folds';
import type {ReviewNote} from '../../utils/changes/notes';

interface ReviewState {
  /** Each task's review notes, by task id. */
  notes: Record<string, ReviewNote[]>;
  /** What was done to each file, by task id, then by where it shows and its path. */
  folds: Record<string, Record<string, FoldMemory>>;
  addNote: (taskId: string, note: Omit<ReviewNote, 'id'>) => void;
  editNote: (taskId: string, id: string, text: string) => void;
  /** Takes these notes away, as once they are sent. */
  removeNotes: (taskId: string, ids: readonly string[]) => void;
  /** Keeps what was done to a file, as it is now. */
  remember: (
    taskId: string,
    key: string,
    fingerprint: string,
    change: Omit<FoldMemory, 'fingerprint'>,
  ) => void;
}

/** A note as it was kept before one could be about several lines. */
interface OneLineNote {
  id: string;
  number: number | null;
  path: string;
  side: 'old' | 'new';
  line: number;
  code: string;
  text: string;
}

/** Drafts kept before notes could be about several lines, about their one. */
function withLines({side, line, code, ...note}: OneLineNote): ReviewNote {
  const at = {side, line};
  // Only a changed line has a work item, so an added one shows by it.
  const sign = side === 'old' ? '-' : note.number === null ? ' ' : '+';
  return {
    ...note,
    from: at,
    to: at,
    numbers: {from: line, to: line},
    lines: [`${sign}${code}`],
  };
}

let made = 0;
/** A note's id, new each time. */
function newId(): string {
  made += 1;
  return `note-${Date.now().toString(36)}-${made}`;
}

/** Review notes and folds on tasks' Changes, kept across restarts. */
export const useReview = create<ReviewState>()(
  persist(
    set => ({
      notes: {},
      folds: {},
      addNote: (taskId, note) =>
        set(state => ({
          notes: {
            ...state.notes,
            [taskId]: [...(state.notes[taskId] ?? []), {...note, id: newId()}],
          },
        })),
      editNote: (taskId, id, text) =>
        set(state => ({
          notes: {
            ...state.notes,
            [taskId]: (state.notes[taskId] ?? []).map(n =>
              n.id === id ? {...n, text} : n,
            ),
          },
        })),
      removeNotes: (taskId, ids) =>
        set(state => ({
          notes: {
            ...state.notes,
            [taskId]: (state.notes[taskId] ?? []).filter(
              n => !ids.includes(n.id),
            ),
          },
        })),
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
      partialize: state => ({notes: state.notes, folds: state.folds}),
      version: 1,
      migrate: (kept, version) => {
        const state = kept as Pick<ReviewState, 'notes' | 'folds'>;
        if (version > 0) return state;
        const notes = kept as {notes: Record<string, OneLineNote[]>};
        return {
          ...state,
          notes: Object.fromEntries(
            Object.entries(notes.notes).map(([task, its]) => [
              task,
              its.map(withLines),
            ]),
          ),
        };
      },
    },
  ),
);

const NONE: readonly ReviewNote[] = [];
const NO_FOLDS: Readonly<Record<string, FoldMemory>> = {};

/** The task's review notes. */
export function useTaskNotes(taskId: string): readonly ReviewNote[] {
  return useReview(state => state.notes[taskId] ?? NONE);
}

/** What was done to the task's files. */
export function useTaskFolds(
  taskId: string,
): Readonly<Record<string, FoldMemory>> {
  return useReview(state => state.folds[taskId] ?? NO_FOLDS);
}
