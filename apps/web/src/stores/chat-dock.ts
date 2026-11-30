import {create} from 'zustand';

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
  setOpen: (open: boolean) => void;
  /** Shows this chat in the project's dock, and opens it. */
  show: (projectId: string, sessionId: string) => void;
  /** Opens the dock, about to ask about the fact. */
  ask: (projectId: string, factKey: string) => void;
  /** The next message is about no fact. */
  stopAsking: (projectId: string) => void;
}

/** The chat dock: open or not, which of a project's chats it shows, and what it asks about. */
export const useChatDock = create<ChatDockState>()(set => ({
  open: false,
  chats: {},
  asking: {},
  setOpen: open => set({open}),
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
}));
