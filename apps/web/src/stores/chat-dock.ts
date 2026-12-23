import {DOCK} from '@tukod/ui';
import {create} from 'zustand';
import {createJSONStorage, persist} from 'zustand/middleware';
import type {Chat} from '@/lib/api';

/** Whose chats a dock shows: a project's, by its id, or `null` for those with no project. */
export type ChatOwner = string | null;

/** The key the dock keeps a project's picks under; the chats with no project have their own. */
export function ownerKey(owner: ChatOwner): string {
  return owner ?? ' tukod';
}

/** What a chat runs on: its coding agent, and that agent's settings. */
export type ChatSettings = Pick<
  Chat,
  'agent' | 'mode' | 'model' | 'effort' | 'autoCompact'
>;

interface ChatDockState {
  /** Whether the chat is docked on the right. */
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
  /**
   * When each chat was last seen, in ms by chat id: as the dock closed on
   * it, or as the app first showed it closed. Its replies after are new.
   */
  seen: Record<string, number>;
  /** The chat shown last, whichever page it was on, and what it ran on. */
  last: {chatId: string; settings: ChatSettings} | null;
  setOpen: (open: boolean) => void;
  setWidth: (width: number) => void;
  /** Shows this chat in the project's dock, and opens it. */
  show: (owner: ChatOwner, sessionId: string) => void;
  /** Opens the dock, about to ask about the fact. */
  ask: (owner: ChatOwner, factKey: string) => void;
  /** The next message is about no fact. */
  stopAsking: (owner: ChatOwner) => void;
  /** The chat was seen at `at`, in ms. */
  markSeen: (chatId: string, at: number) => void;
  /** The chat shows, running on this. */
  setLast: (chatId: string, settings: ChatSettings) => void;
}

/** The chat dock: open or not, which of a project's chats it shows, and what it asks about. */
export const useChatDock = create<ChatDockState>()(
  persist(
    set => ({
      open: false,
      chats: {},
      asking: {},
      width: DOCK.default,
      seen: {},
      last: null,
      setOpen: open => set({open}),
      setWidth: width => set({width}),
      show: (owner, sessionId) =>
        set(state => ({
          open: true,
          chats: {...state.chats, [ownerKey(owner)]: sessionId},
        })),
      ask: (owner, factKey) =>
        set(state => ({
          open: true,
          asking: {...state.asking, [ownerKey(owner)]: factKey},
        })),
      stopAsking: owner =>
        set(state => {
          const {[ownerKey(owner)]: _, ...rest} = state.asking;
          return {asking: rest};
        }),
      markSeen: (chatId, at) =>
        set(state => ({seen: {...state.seen, [chatId]: at}})),
      setLast: (chatId, settings) => set({last: {chatId, settings}}),
    }),
    {
      name: 'tukod.chat-dock',
      storage: createJSONStorage(() => localStorage),
      // Only its width is kept; what is open starts afresh.
      partialize: state => ({width: state.width}),
    },
  ),
);
