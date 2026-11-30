import {DOCK} from '@tukod/ui';
import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';

interface ChatDockState {
  /** Whether the project's chat is docked on the right. */
  open: boolean;
  /** The chat each project's dock shows, by project id, once one is picked. */
  chats: Record<string, string>;
  /**
   * The fact each project's next message is about, by its key, as Ask the
   * chat drops it into the composer.
   */
  asking: Record<string, string>;
  /** How wide the dock is, one width for every project, kept across restarts. */
  width: number;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
  /** Shows this chat in the project's dock, and opens it. */
  show: (projectId: string, sessionId: string) => void;
  /** Opens the dock, about to ask about the fact. */
  ask: (projectId: string, factKey: string) => void;
  /** The next message is about no fact. */
  stopAsking: (projectId: string) => void;
}

/** The chat dock: open or not, which of a project's chats it shows, and what it asks about. */
export const useChatDock = create<ChatDockState>()(
  persist(
    set => ({
      open: false,
      chats: {},
      asking: {},
      width: DOCK.default,
      setOpen: open => set({open}),
      setWidth: width => set({width}),
      show: (projectId, sessionId) =>
        set(state => ({
          open: true,
          chats: {...state.chats, [projectId]: sessionId},
        })),
      ask: (projectId, factKey) =>
        set(state => ({
          open: true,
          asking: {...state.asking, [projectId]: factKey},
        })),
      stopAsking: projectId =>
        set(state => {
          const {[projectId]: _, ...rest} = state.asking;
          return {asking: rest};
        }),
    }),
    {
      name: 'tukod.chat-dock',
      storage: createJSONStorage(() => localStorage),
      // Only its width is kept; what is open starts afresh.
      partialize: state => ({width: state.width}),
    },
  ),
);
