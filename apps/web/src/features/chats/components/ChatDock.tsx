import {useQueryClient, useSuspenseQuery} from '@tanstack/react-query';
import {Link, useNavigate} from '@tanstack/react-router';
import {
  ChatHeader,
  ChatScroll,
  Composer,
  FactTag,
  GivenAnswers,
  HeldOpen,
  QueuedMessage,
  SearchBar,
  TextAction,
} from '@tukod/ui';
import {Trash2} from 'lucide-react';
import {useEffect, useRef, useState} from 'react';
import {useCodingAgents} from '@/api/coding-agents';
import {
  useAnswerPermission,
  useChats,
  useSessionFeed,
  useStopSession,
} from '@/api/sessions';
import {ChatFeed} from '@/components/chat-feed/ChatFeed';
import {useNow} from '@/hooks/use-now';
import {Attached} from '@/components/attached/Attached';
import {useFileDraft} from '@/hooks/use-file-draft';
import {useReport, useReports} from '@/hooks/use-reports';
import {useSearch} from '@/hooks/use-search';
import {useShowSaid} from '@/hooks/use-show-said';
import {
  type Chat,
  type CodingAgent,
  messageOf,
  type SessionEvent,
} from '@/lib/api';
import {useTRPC} from '@/lib/trpc';
import {useAsked} from '@/stores/asks';
import {ownerKey, useChatDock} from '@/stores/chat-dock';
import {useRecents} from '@/stores/recents';
import {ageOf} from '@/utils/age';
import type {Picture} from '@/utils/pictures/pictures';
import type {SentFile} from '@/utils/sent-files/sent-files';
import {answersOf, type FeedItem, feedOf} from '@/utils/session-feed/feed';
import {answersText, partsOfFeed} from '@/utils/session-feed/search';
import {aboutFact} from '@/utils/session-feed/where';
import {
  type ChatChanges,
  useCreateChat,
  useRemoveQueued,
  useSendMessage,
  useSendQueuedNow,
  useUpdateChat,
} from '../api/chats';
import {useChatQuestions} from '../api/questions';
import {useCarriedSettings} from '../hooks/use-carried-settings';
import {useChatDeletion} from '../hooks/use-chat-deletion';
import {useView} from '../hooks/use-view';
import {activityOf, newestFirst} from '../utils/activity';
import {blankChat, chatName} from '../utils/name';
import {cardOf} from '../utils/questions';
import {ChatContext} from './ChatContext';
import {ChatOptions} from './ChatOptions';
import {ChatPlace} from './ChatPlace';
import {ChatQuestions, usePickedQuestion} from './ChatQuestions';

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
  const opened = useRecents(s => s.opened);
  useEffect(() => {
    // One with nothing said has nothing to come back to.
    if (chat.title !== null) opened({kind: 'chat', id: chat.id, projectId});
  }, [chat.id, chat.title, projectId, opened]);
  const feed = useSessionFeed(chat.id, projectId);
  const questions = useChatQuestions(chat.id, feed.events);
  const card = cardOf(questions, usePickedQuestion(projectId));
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
  const sendQueuedNow = useSendQueuedNow();
  const removeQueued = useRemoveQueued();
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
  const draft = useFileDraft(chat.id, setError);
  const messages = useRef<HTMLDivElement>(null);

  // What was sent shows at once, until the queue or the log has it.
  const logged = feedOf(feed.events, feed.draft, feed.status === 'working');
  const known = new Set([
    ...feed.queued.map(message => message.id),
    ...feed.events.map(sentIdOf),
  ]);
  const onItsWay = sending.filter(
    s => s.chatId === chat.id && !known.has(s.id),
  );
  const forget = (...ids: string[]) =>
    setSending(old => old.filter(s => !ids.includes(s.id)));
  // From its first message on, its coding agent is set.
  const started =
    chat.agentSessionId !== null ||
    chat.title !== null ||
    feed.queued.length > 0 ||
    onItsWay.length > 0 ||
    logged.some(item => item.kind === 'you');
  const change = (changes: ChatChanges) =>
    updateChat.mutateAsync({sessionId: chat.id, ...changes}).catch(fail);
  useCarriedSettings(chat, started, change);
  const items: FeedItem[] = [
    ...logged,
    ...onItsWay.map(s => ({
      kind: 'you' as const,
      id: s.id,
      text: s.text,
      where: s.where,
      at: s.at,
      ...(s.images.length > 0 && {images: s.images}),
      ...(s.files.length > 0 && {files: s.files}),
    })),
  ];

  /** Sends what is in the box, which empties at once, and shows it until the queue or the log has it. */
  async function sendMessage(
    words: string,
    {now}: {now: boolean},
  ): Promise<void> {
    setError(null);

    setTexts(t => ({...t, [chat.id]: ''}));
    const going = draft.ready();
    draft.clear();
    // One just dropped in may still be on its way.
    const {images, files} = await going;
    const id = crypto.randomUUID();
    setSending(old => [
      ...old,
      {
        id,
        chatId: chat.id,
        text: words,
        where: asking !== undefined && view !== undefined ? view : null,
        at: new Date(),
        images,
        files,
      },
    ]);
    // It resolves when the turn ends; the box empties now.
    send
      .mutateAsync({
        sessionId: chat.id,
        id,
        text: words,
        whenBusy: now ? 'interrupt' : 'queue',
        ...(view !== undefined && {view}),
        ...(images.length > 0 && {images}),
        ...(files.length > 0 && {files: files.map(({path}) => path)}),
        // What it is said over, which its agent is told.
        ...(card && {
          question: {
            taskId: card.shown.taskId,
            number: card.shown.number,
          },
        }),
      })
      .catch(fail)
      // The log has it by now, unless it was dropped or refused.
      .finally(() => forget(id));
    if (asking !== undefined) stopAsking(projectId);
  }

  /** Shows a new chat, with something to say in it if any. */
  async function newChat(words = ''): Promise<void> {
    try {
      // An untitled chat still empty is opened rather than another made.
      const {id} =
        blankChat(chats) ?? (await createChat.mutateAsync({projectId}));
      show(projectId, id);
      if (words !== '') setTexts(t => ({...t, [id]: words}));
    } catch (e) {
      fail(e);
    }
  }

  useAsked('new-chat', projectId, async ({text: words}) => {
    await newChat(words);
    messages.current?.closest('aside')?.querySelector('textarea')?.focus();
  });
  useAsked('delete-chat', chat.id, () => deletion.ask(chat));
  useShowSaid(chat.id, messages);

  const search = useSearch({
    area: () => messages.current?.closest('aside') ?? null,
    drawn: messages,
    partsOf: words => [
      ...partsOfFeed(items, words),
      ...feed.queued.map(({id, text: said, answers}) => ({
        id,
        text: answers ? answersText(answersOf(answers)) : said,
        inside: [],
      })),
    ],
    newest: 'last',
  });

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
        onNewChat={() => newChat()}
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
      {projectId !== null && <ChatPlace projectId={projectId} />}
      {deletion.dialog}
      {search.open && (
        <div className="px-10 pt-10">
          <SearchBar label="Search the chat" {...search.open.bar} />
        </div>
      )}
      {/* Another chat picked, its messages fade in. */}
      <ChatScroll
        key={chat.id}
        label={name}
        className="flex-1 transition-opacity duration-180 ease-out starting:opacity-0"
      >
        <div ref={messages} className="contents">
          <HeldOpen value={search.held}>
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
          </HeldOpen>
          {feed.queued.map(
            ({id, text: words, images, files, answers, held}) => (
              <QueuedMessage
                key={id}
                held={held ?? false}
                onSendNow={() =>
                  sendQueuedNow
                    .mutateAsync({sessionId: chat.id, messageId: id})
                    .catch(fail)
                }
                onRemove={() => {
                  forget(id);
                  return removeQueued
                    .mutateAsync({sessionId: chat.id, messageId: id})
                    .catch(fail);
                }}
              >
                {answers ? (
                  <div data-part={id}>
                    <GivenAnswers answers={answersOf(answers)} />
                  </div>
                ) : (
                  words !== '' && (
                    <p data-part={id} className="whitespace-pre-wrap">
                      {words}
                    </p>
                  )
                )}
                <Attached images={images} files={files} />
              </QueuedMessage>
            ),
          )}
        </div>
      </ChatScroll>
      {error && (
        <p role="alert" className="px-14 pb-6 text-small text-failed">
          {error}
        </p>
      )}
      {card && (
        <ChatQuestions
          projectId={projectId}
          questions={questions}
          card={card}
        />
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
                onChange={change}
              />
            </>
          }
          files={draft.files}
          onRemoveFile={draft.remove}
          onAddFiles={files => {
            setError(null);
            draft.add(files);
          }}
          onSend={(words, options) => {
            void sendMessage(words, options);
          }}
          onStop={() => {
            // What waits is dropped with the turn.
            forget(...feed.queued.map(message => message.id));
            return stop.mutateAsync({sessionId: chat.id}).catch(fail);
          }}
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

/** A message sent, shown before the queue or the log has it. */
interface Sending {
  /** What the queue and the log know it by. */
  id: string;
  chatId: string;
  text: string;
  where: string | null;
  at: Date;
  images: Picture[];
  files: SentFile[];
}

/** The id a message in the log was sent with, if the event is one. */
function sentIdOf({type, data}: SessionEvent): string | undefined {
  if (type !== 'prompt') return undefined;
  const {id} = (data ?? {}) as {id?: unknown};
  return typeof id === 'string' ? id : undefined;
}
