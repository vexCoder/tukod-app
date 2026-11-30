// What a chat is called: its first message's first line, or New chat until
// one is sent.
import type {Chat} from '@/lib/api';

/** A chat's name, as every place shows it. */
export function chatName(chat: Pick<Chat, 'title'>): string {
  return chat.title ?? 'New chat';
}

/**
 * The chat a new one would be: an untitled chat still empty, if the project
 * has one, so a second isn't made beside it.
 */
export function blankChat<T extends Pick<Chat, 'title'>>(
  chats: readonly T[],
): T | undefined {
  return chats.find(chat => chat.title === null);
}
