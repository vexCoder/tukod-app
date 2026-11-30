import {useQueryClient, useSuspenseQuery} from '@tanstack/react-query';
import {ChatHeader, ChatScroll, Composer, WhereTag} from '@tukod/ui';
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
import {feedOf} from '@/utils/session-feed/feed';
import {aboutFact, placeOf} from '@/utils/session-feed/where';
import {useCreateChat, useSendMessage} from '../api/chats';
import {useView} from '../hooks/use-view';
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
  const number = chats.indexOf(chat) + 1;
  const feed = useSessionFeed(chat.id, projectId);
  const createChat = useCreateChat(projectId);
  const send = useSendMessage();
  const stop = useStopSession();
  const answer = useAnswerPermission();
  const page = useView();
  const asking = useChatDock(s => s.asking[projectId]);
  const stopAsking = useChatDock(s => s.stopAsking);
  // Asking about a fact says which, and where the person is.
  const view =
    asking === undefined
      ? page
      : aboutFact(asking, page ?? "the project's overview");
  const [texts, setTexts] = useState<Record<string, string>>({});
  const [sayWhere, setSayWhere] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const text = texts[chat.id] ?? '';
  const fail = (e: unknown) => setError(messageOf(e));

  return (
    <>
      <ChatHeader
        chats={chats.map((c, at) => ({
          id: c.id,
          title: `Chat ${at + 1}`,
          status: c.id === chat.id ? feed.status : c.status,
        }))}
        chatId={chat.id}
        onChatChange={id => show(projectId, id)}
        onNewChat={async () => {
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
            who={`Chat ${number}`}
            events={feed.events}
          />
        }
      />
      <ChatScroll label={`Chat ${number}`} className="flex-1">
        <ChatFeed
          items={feedOf(feed.events, feed.draft)}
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
          view !== undefined && (sayWhere || asking !== undefined) ? (
            <WhereTag
              {...placeOf(view)}
              onRemove={() =>
                asking === undefined
                  ? setSayWhere(false)
                  : stopAsking(projectId)
              }
            />
          ) : undefined
        }
        onSend={(said, {now}) => {
          setError(null);
          setTexts(t => ({...t, [chat.id]: ''}));
          // It resolves when the turn ends; the box empties now.
          send
            .mutateAsync({
              sessionId: chat.id,
              text: said,
              whenBusy: now ? 'interrupt' : 'queue',
              ...((sayWhere || asking !== undefined) &&
                view !== undefined && {view}),
            })
            .catch(fail);
          if (asking !== undefined) stopAsking(projectId);
        }}
        onStop={() => stop.mutateAsync({sessionId: chat.id}).catch(fail)}
      />
    </>
  );
}
