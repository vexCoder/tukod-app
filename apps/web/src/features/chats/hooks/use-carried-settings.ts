import {useEffect} from 'react';
import type {Chat} from '@/lib/api';
import {type ChatSettings, useChatDock} from '@/stores/chat-dock';
import type {ChatChanges} from '../api/chats';

/** What the chat would change to run on `settings`; `null` when it does already. */
export function changesTo(
  settings: ChatSettings,
  chat: ChatSettings,
): ChatChanges | null {
  const {agent, mode, model, effort, autoCompact} = settings;
  const changes: ChatChanges = {
    ...(agent !== chat.agent && {agent}),
    ...(mode !== chat.mode && {mode}),
    ...(model !== chat.model && {model}),
    ...(effort !== chat.effort && {effort}),
    ...(autoCompact !== chat.autoCompact && {autoCompact}),
  };
  return Object.keys(changes).length > 0 ? changes : null;
}

/**
 * Keeps what you picked as you go from chat to chat: one with nothing said
 * yet takes the agent and settings of the chat you came from, on whichever
 * page that was. One that has started keeps its own.
 */
export function useCarriedSettings(
  chat: Chat,
  started: boolean,
  change: (changes: ChatChanges) => unknown,
): void {
  const {id, agent, mode, model, effort, autoCompact} = chat;
  useEffect(() => {
    const own = {agent, mode, model, effort, autoCompact};
    const {last, setLast} = useChatDock.getState();
    if (last !== null && last.chatId !== id && !started) {
      const changes = changesTo(last.settings, own);
      setLast(id, last.settings);
      if (changes) void change(changes);
      return;
    }
    setLast(id, own);
    // `change` is made anew each time it shows: only what it runs on counts.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, agent, mode, model, effort, autoCompact, started]);
}
