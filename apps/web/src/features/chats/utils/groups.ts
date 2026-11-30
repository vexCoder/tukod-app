import type {SessionStatus} from '@/lib/api';

/** The Chats list's groups, in order, each with its heading. */
export const CHAT_GROUPS: ReadonlyArray<{
  status: SessionStatus;
  title: string;
}> = [
  {status: 'waiting', title: 'Waiting on you'},
  {status: 'working', title: 'Working'},
  {status: 'idle', title: 'Idle'},
];

/**
 * The chats by what each is doing, in the groups' order, leaving out empty
 * ones. Each keeps its number in the project, as in Chat 2, counted in the
 * order they were made; each group lists its newest chat first.
 */
export function groupChats<T extends {status: SessionStatus}>(
  chats: readonly T[],
): Array<{
  status: SessionStatus;
  title: string;
  chats: Array<{chat: T; number: number}>;
}> {
  const numbered = chats.map((chat, at) => ({chat, number: at + 1}));
  return CHAT_GROUPS.map(group => ({
    ...group,
    chats: numbered.filter(({chat}) => chat.status === group.status).reverse(),
  })).filter(group => group.chats.length > 0);
}
