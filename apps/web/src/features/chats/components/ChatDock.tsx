import {useQueryClient, useSuspenseQuery} from '@tanstack/react-query';
import {Link, useNavigate} from '@tanstack/react-router';
import {ChatHeader, ChatScroll, Composer, FactTag, TextAction} from '@tukod/ui';
import {Trash2} from 'lucide-react';
import {useEffect, useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {
  useAnswerPermission,
  useChats,
  useSessionFeed,
  useStopSession,
} from '@/api/sessions';
import {ChatFeed} from '@/components/chat-feed/ChatFeed';
import {useNow} from '@/hooks/use-now';
import {usePictureDraft} from '@/hooks/use-picture-draft';
import {useReport, useReports} from '@/hooks/use-reports';
import {type Chat, type CodingAgent, messageOf} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {ownerKey, useChatDock} from '@/stores/chat-dock';
import {ageOf} from '@/utils/age';
import type {Picture} from '@/utils/pictures/pictures';
import {type FeedItem, feedOf} from '@/utils/session-feed/feed';
import {aboutFact} from '@/utils/session-feed/where';
import {useCreateChat, useSendMessage, useUpdateChat} from '../api/chats';
import {useChatDeletion} from '../hooks/use-chat-deletion';
import {useView} from '../hooks/use-view';
import {activityOf, newestFirst} from '../utils/activity';
import {blankChat, chatName} from '../utils/name';
import {ChatContext} from './ChatContext';
import {ChatOptions} from './ChatOptions';
import {ChatPlace} from './ChatPlace';

/** The chat with the project's agent, or with no project's, docked on the right of every screen. */
export function ChatDock({projectId}: {projectId: string | null}) {
  const {data: chats} = useChats(projectId);
  return chats.length === 0 ? (
    <FirstChat projectId={projectId} />
  ) : (
    <DockedChat projectId={projectId} />
  );
}

/** Makes the project's first chat, the first time the dock opens. */
function FirstChat({projectId}: {projectId: string | null}) {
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

function DockedChat({projectId}: {projectId: string | null}) {
  const {data: chats} = useChats(projectId);
  const picked = useChatDock(s => s.chats[ownerKey(projectId)]);
  const show = useChatDock(s => s.show);
  const chat = chats.find(c => c.id === picked) ?? chats.at(-1)!;
  const name = chatName(chat);
  const feed = useSessionFeed(chat.id, projectId);
  const createChat = useCreateChat(projectId);
  // While the switcher shows, or a chat is about to be deleted, each other
  // chat's log says when it last did something; what they said is kept.
  const [switching, setSwitching] = useState(false);
  const [lastOf, report] = useReports<Date | null>();
  const now = useNow();
  const last = {...lastOf, [chat.id]: feed.events.at(-1)?.createdAt ?? null};
  const ordered = newestFirst(chats, last);
  const deletion = useChatDeletion(projectId, ordered, chat.id);
  const deleting = (of: Chat, label: string) => [
    {
      label,
      icon: Trash2,
      danger: true,
      onSelect: () => deletion.ask(of),
    },
  ];
  const send = useSendMessage();
  const stop = useStopSession();
  const answer = useAnswerPermission();
  const updateChat = useUpdateChat(projectId);
  const navigate = useNavigate();
  const {agents, checking} = useCodingAgents();
  const agent = agents.find(a => a.id === chat.agent);
  // While the agents start, they aren't named yet.
  const agentName = agent?.name ?? (checking ? 'the agent' : chat.agent);
  const page = useView();
  const asking = useChatDock(s => s.asking[ownerKey(projectId)]);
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
  const draft = usePictureDraft(chat.id, setError);

  // What was sent shows at once, until the log has it.
  const logged = feedOf(feed.events, feed.draft, feed.status === 'working');
  const said = logged.filter(item => item.kind === 'you').length;
  const waiting = sending.filter(s => s.chatId === chat.id && s.after >= said);
  // One queued behind the turn shows in the composer's queue instead.
  const shownNow = waiting.filter(s => !feed.queued.includes(s.text));
  // From its first message on, its coding agent is set.
  const started =
    chat.agentSessionId !== null ||
    chat.title !== null ||
    said > 0 ||
    waiting.length > 0;
  const items: FeedItem[] = [
    ...logged,
    ...shownNow.map(s => ({
      kind: 'you' as const,
      id: s.id,
      text: s.text,
      where: s.where,
      at: s.at,
      ...(s.images.length > 0 && {images: s.images}),
    })),
  ];

  return (
    <>
      {(switching || deletion.asking) &&
        chats
          .filter(c => c.id !== chat.id)
          .map(c => (
            <ChatWatch
              key={c.id}
              chatId={c.id}
              projectId={projectId}
              onReport={report}
            />
          ))}
      <ChatHeader
        chats={ordered.map(c => ({
          id: c.id,
          title: chatName(c),
          untitled: c.title === null,
          status: c.id === chat.id ? feed.status : c.status,
          when: ageOf(activityOf(c, last), now),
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
        onSwitcherOpenChange={setSwitching}
        context={
          <>
            {started && (
              <span className="min-w-0 truncate text-small text-faint">
                {agentName}
              </span>
            )}
            <ChatContext
              key={chat.id}
              sessionId={chat.id}
              who={name}
              events={feed.events}
            />
          </>
        }
        actions={deleting(chat, 'Delete this chat…')}
        chatActions={choice => {
          const of = chats.find(c => c.id === choice.id);
          return of ? deleting(of, 'Delete chat…') : [];
        }}
      />
      <ChatPlace projectId={projectId} />
      {deletion.dialog}
      {/* Another chat picked, its messages fade in. */}
      <ChatScroll
        key={chat.id}
        label={name}
        className="flex-1 transition-opacity duration-180 ease-out starting:opacity-0"
      >
        <ChatFeed
          items={items}
          agent={agentName}
          agentId={chat.agent}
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
      {started && agent && unusable(agent) ? (
        <p className="flex flex-wrap items-center gap-x-8 gap-y-4 border-t border-line px-14 py-12 text-small text-muted">
          {unusable(agent)}
          <TextAction kind="link" render={<Link to="/settings" />}>
            Open Settings →
          </TextAction>
        </p>
      ) : (
        <Composer
          status={feed.status}
          value={text}
          onValueChange={value => setTexts(t => ({...t, [chat.id]: value}))}
          placeholder={`Message ${agentName}…`}
          queued={feed.queued}
          where={
            <>
              {asking !== undefined && (
                <FactTag
                  factKey={asking}
                  onRemove={() => stopAsking(projectId)}
                />
              )}
              <ChatOptions
                chat={chat}
                agents={agents}
                started={started}
                onLogIn={() => navigate({to: '/settings'})}
                onChange={changes =>
                  updateChat
                    .mutateAsync({sessionId: chat.id, ...changes})
                    .catch(fail)
                }
              />
            </>
          }
          files={draft.files}
          onRemoveFile={draft.remove}
          onAddFiles={files => {
            setError(null);
            void draft.add(files);
          }}
          onSend={(words, {now}) => {
            setError(null);
            setTexts(t => ({...t, [chat.id]: ''}));
            const images = draft.pictures;
            draft.clear();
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
                images,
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
                ...(images.length > 0 && {images}),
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
      )}
    </>
  );
}

/**
 * Why a chat on the agent can't go on, while it can't run, as the line in
 * the composer's place says it; `null` while it runs.
 */
function unusable(agent: CodingAgent): string | null {
  switch (agent.status) {
    case 'login':
      return `${agent.name} isn't signed in. Log in to ${agent.name} first, then come back to this chat.`;
    case 'missing':
      return `${agent.name} isn't installed, so this chat can't continue.`;
    case 'failed':
      return `${agent.name} couldn't start, so this chat can't continue.`;
    case 'ready':
      return null;
  }
}

/** Tells when a chat last did something, from its log. It shows nothing itself. */
function ChatWatch({
  chatId,
  projectId,
  onReport,
}: {
  chatId: string;
  projectId: string | null;
  onReport: (id: string, at: Date | null) => void;
}) {
  const feed = useSessionFeed(chatId, projectId);
  useReport(onReport, chatId, feed.events.at(-1)?.createdAt ?? null);
  return null;
}

/** A message sent, shown before the log has it. */
interface Sending {
  id: string;
  chatId: string;
  text: string;
  where: string | null;
  at: Date;
  images: Picture[];
  /** How many of your messages the log had before it: it shows until there are more. */
  after: number;
}
