// The order the chat's switcher lists a project's chats in: the one that
// last did something first.
import type {Chat} from '@/lib/api';

/** When each chat last did something, by id, as its log says: its last event. */
export type LastActivity = Readonly<Record<string, Date | null | undefined>>;

/**
 * When the chat last did something: its log's last event, or, before its
 * log is read or while it is empty, when it last changed.
 */
export function activityOf(
  chat: Pick<Chat, 'id' | 'updatedAt'>,
  last: LastActivity,
): Date {
  return last[chat.id] ?? chat.updatedAt;
}

/**
 * The chats, newest activity first. Of two that did something at the same
 * moment, the one made later comes first; the chats come oldest first, as
 * the project lists them.
 */
export function newestFirst<T extends Pick<Chat, 'id' | 'updatedAt'>>(
  chats: readonly T[],
  last: LastActivity,
): T[] {
  return chats
    .map((chat, made) => ({chat, made, at: activityOf(chat, last).getTime()}))
    .sort((a, b) => b.at - a.at || b.made - a.made)
    .map(({chat}) => chat);
}
