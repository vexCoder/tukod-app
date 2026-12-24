import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

/** Something the person had open. */
export type Recent =
  | {kind: 'task' | 'workflow'; id: string}
  /** A chat, and the project it is in; `null` for none. */
  | {kind: 'chat'; id: string; projectId: string | null};

/** More than show, as some may be gone by then. */
const KEPT = 12;

interface RecentsState {
  /** The last ones open, the newest first. */
  recents: readonly Recent[];
  /** It is open. */
  opened: (what: Recent) => void;
}

/** The tasks, chats and workflows last open, kept across restarts. */
export const useRecents = create<RecentsState>()(
  persist(
    set => ({
      recents: [],
      opened: what =>
        set(({recents}) => ({
          recents: [what, ...recents.filter(r => r.id !== what.id)].slice(
            0,
            KEPT,
          ),
        })),
    }),
    {name: 'tukod.recents', storage: createJSONStorage(() => localStorage)},
  ),
);
