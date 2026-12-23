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
  /**
   * The question each project's chat has up, picked with Discuss. It stays
   * until it is answered, or the person goes to another.
   */
  discussing: Record<string, {taskId: string; number: number}>;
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
  /** Shows the chat that asked the question, with that question up. */
  discuss: (
    owner: ChatOwner,
    sessionId: string,
    question: {taskId: string; number: number},
  ) => void;
  /** Brings a question up in the chat; with none, the first that waits is. */
  bringUp: (
    owner: ChatOwner,
    question: {taskId: string; number: number} | undefined,
  ) => void;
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
      discussing: {},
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
      discuss: (owner, sessionId, {taskId, number}) =>
        set(state => ({
          open: true,
          chats: {...state.chats, [ownerKey(owner)]: sessionId},
          discussing: {
            ...state.discussing,
            [ownerKey(owner)]: {taskId, number},
          },
        })),
      bringUp: (owner, question) =>
        set(state => {
          const {[ownerKey(owner)]: _, ...rest} = state.discussing;
          return {
            discussing: question
              ? {
                  ...rest,
                  [ownerKey(owner)]: {
                    taskId: question.taskId,
                    number: question.number,
                  },
                }
              : rest,
          };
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
