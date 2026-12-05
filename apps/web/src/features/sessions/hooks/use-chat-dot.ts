import {useQuery} from '@tanstack/react-query';
import {useEffect, useRef} from 'react';
import {useSessionFeed} from '@/api/sessions';
import {useTRPC} from '@/lib/trpc';
import {ownerKey, useChatDock} from '@/stores/chat-dock';
import {type ChatDot, chatDotOf} from '../utils/chat-dot';

/**
 * The Chat toggle's dot for the project's chat, the one the dock shows:
 * while the dock is closed, its stream is heard, and a reply after the
 * chat was last seen, or the chat waiting on you, marks the toggle.
 */
export function useChatDot(projectId: string | null): ChatDot {
  const trpc = useTRPC();
  const open = useChatDock(s => s.open);
  const picked = useChatDock(s => s.chats[ownerKey(projectId)]);
  const {data: chats} = useQuery(
    trpc.sessions.listProjectSessions.queryOptions({projectId}),
  );
  const chat = chats?.find(c => c.id === picked) ?? chats?.at(-1);
  const chatId = chat?.id ?? null;
  const seenAt = useChatDock(s =>
    chatId === null ? undefined : s.seen[chatId],
  );
  const markSeen = useChatDock(s => s.markSeen);
  const known = seenAt !== undefined;
  // While the dock is open the chat shows: it's seen until the dock closes
  // or shows another chat.
  const was = useRef({open, chatId});
  useEffect(() => {
    const before = was.current;
    was.current = {open, chatId};
    if (before.open && before.chatId !== null) {
      if (!open || before.chatId !== chatId)
        markSeen(before.chatId, Date.now());
    }
    // First shown closed: what it said before isn't new.
    if (!open && chatId !== null && !known) markSeen(chatId, Date.now());
  }, [chatId, open, known, markSeen]);
  // Only heard while the dock is closed: the dock hears it while open.
  const feed = useSessionFeed(open ? null : chatId, projectId);
  return chatDotOf({
    open,
    status: open ? 'idle' : feed.status,
    events: feed.events,
    seenAt,
  });
}
