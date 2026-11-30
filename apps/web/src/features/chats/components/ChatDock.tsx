import {useQueryClient, useSuspenseQuery} from '@tanstack/react-query';
import {ChatHeader, ChatScroll, Composer, FactTag} from '@tukod/ui';
import {useEffect, useState} from 'react';
import {
  useAnswerPermission,
  useChats,
  useSessionFeed,
  useStopSession,
} from '@/api/sessions';
import {ChatFeed} from '@/components/chat-feed/ChatFeed';
import {messageOf} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useChatDock} from '@/stores/chat-dock';
import {type FeedItem, feedOf} from '@/utils/session-feed/feed';
import {aboutFact} from '@/utils/session-feed/where';
import {useCreateChat, useSendMessage} from '../api/chats';
import {useChatActions} from '../hooks/use-chat-actions';
import {useView} from '../hooks/use-view';
import {blankChat, chatName} from '../utils/name';
import {ChatContext} from './ChatContext';

/** The project's chat with its agent, docked on the right of every screen. */
export function ChatDock({projectId}: {projectId: string}) {
  const {data: chats} = useChats(projectId);
  return chats.length === 0 ? (
    <FirstChat projectId={projectId} />
  ) : (
    <DockedChat projectId={projectId} />
  );
}

/** Makes the project's first chat, the first time the dock opens. */
function FirstChat({projectId}: {projectId: string}) {
  const trpc = useTRPC();
  const queryClient = useQueryClient();
  const {data: chat} = useSuspenseQuery(
    trpc.sessions.getProjectSession.queryOptions({projectId}),
  );
  useEffect(() => {
    queryClient.setQueryData(
      trpc.sessions.listProjectSessions.queryKey({projectId}),
      old => (old && old.length > 0 ? old : [chat]),
    );
  }, [chat, projectId, queryClient, trpc]);
  return null;
}

function DockedChat({projectId}: {projectId: string}) {
  const {data: chats} = useChats(projectId);
  const picked = useChatDock(s => s.chats[projectId]);
  const show = useChatDock(s => s.show);
  const chat = chats.find(c => c.id === picked) ?? chats.at(-1)!;
  const name = chatName(chat);
  const feed = useSessionFeed(chat.id, projectId);
  const createChat = useCreateChat(projectId);
  const actions = useChatActions(chat, projectId, chats);
  const send = useSendMessage();
  const stop = useStopSession();
  const answer = useAnswerPermission();
  const page = useView();
  const asking = useChatDock(s => s.asking[projectId]);
  const stopAsking = useChatDock(s => s.stopAsking);
  // The page goes with every message, unseen; a fact asked about shows.
  const view =
    asking === undefined
      ? page
      : aboutFact(asking, page ?? "the project's overview");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [sending, setSending] = useState<Sending[]>([]);
  const [error, setError] = useState<string | null>(null);
  const text = texts[chat.id] ?? '';
  const fail = (e: unknown) => setError(messageOf(e));

  // What was sent shows at once, until the log has it.
  const logged = feedOf(feed.events, feed.draft);
  const said = logged.filter(item => item.kind === 'you').length;
  const waiting = sending.filter(s => s.chatId === chat.id && s.after >= said);
  // One queued behind the turn shows in the composer's queue instead.
  const shownNow = waiting.filter(s => !feed.queued.includes(s.text));
  const items: FeedItem[] = [
    ...logged,
    ...shownNow.map(s => ({
      kind: 'you' as const,
      id: s.id,
      text: s.text,
      where: s.where,
      at: s.at,
    })),
  ];

  return (
    <>
      <ChatHeader
        chats={chats.map(c => ({
          id: c.id,
          title: chatName(c),
          untitled: c.title === null,
          status: c.id === chat.id ? feed.status : c.status,
        }))}
        chatId={chat.id}
        onChatChange={id => show(projectId, id)}
        onNewChat={async () => {
          // An untitled chat still empty is opened rather than another made.
          const blank = blankChat(chats);
          if (blank) {
            show(projectId, blank.id);
            return;
          }
          try {
            const made = await createChat.mutateAsync({projectId});
            show(projectId, made.id);
          } catch (e) {
            fail(e);
          }
        }}
        context={
          <ChatContext
            key={chat.id}
            sessionId={chat.id}
            who={name}
            events={feed.events}
          />
        }
        actions={actions.items}
      />
      {actions.dialogs}
      <ChatScroll label={name} className="flex-1">
        <ChatFeed
          items={items}
          onAnswer={(toolCallId, decision) =>
            answer
              .mutateAsync({sessionId: chat.id, toolCallId, decision})
              .catch(fail)
          }
        />
      </ChatScroll>
      {error && (
        <p role="alert" className="px-14 pb-6 text-small text-failed">
          {error}
        </p>
      )}
      <Composer
        status={feed.status}
        value={text}
        onValueChange={value => setTexts(t => ({...t, [chat.id]: value}))}
        placeholder="Message Claude Code…"
        queued={feed.queued}
        where={
          asking !== undefined ? (
            <FactTag factKey={asking} onRemove={() => stopAsking(projectId)} />
          ) : undefined
        }
        onSend={(words, {now}) => {
          setError(null);
          setTexts(t => ({...t, [chat.id]: ''}));
          const id = `sending-${Date.now()}-${sending.length}`;
          setSending(old => [
            // Those the log has caught up with go.
            ...old.filter(s => s.chatId !== chat.id || s.after >= said),
            {
              id,
              chatId: chat.id,
              text: words,
              where: asking !== undefined && view !== undefined ? view : null,
              at: new Date(),
              after: said + waiting.length,
            },
          ]);
          // It resolves when the turn ends; the box empties now.
          send
            .mutateAsync({
              sessionId: chat.id,
              text: words,
              whenBusy: now ? 'interrupt' : 'queue',
              ...(view !== undefined && {view}),
            })
            .catch((e: unknown) => {
              // Refused, it never reaches the log: it stops showing.
              setSending(old => old.filter(s => s.id !== id));
              fail(e);
            });
          if (asking !== undefined) stopAsking(projectId);
        }}
        onStop={() => stop.mutateAsync({sessionId: chat.id}).catch(fail)}
      />
    </>
  );
}

/** A message sent, shown before the log has it. */
interface Sending {
  id: string;
  chatId: string;
  text: string;
  where: string | null;
  at: Date;
  /** How many of your messages the log had before it: it shows until there are more. */
  after: number;
}
