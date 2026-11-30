import {
  Button,
  EmptyState,
  EventLine,
  Icon,
  ListGroup,
  ListRow,
  PageTitle,
  RowMeta,
  Status,
  WindowCell,
} from '@tukod/ui';
import {CircleX, ListPlus, MessageSquare, Plus} from 'lucide-react';
import {useMemo, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {useNow} from '@/features/tasks/hooks/use-now';
import {useReport, useReports} from '@/features/tasks/hooks/use-reports';
import {ageOf} from '@/features/tasks/utils/age';
import {type Chat, messageOf} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {useChats, useCreateChat, useSessionFeed} from '../api/chats';
import {feedOf} from '../utils/feed';
import {groupChats} from '../utils/groups';
import {firstWords, lineOf, type SessionLine} from '../utils/line';
import {lineIcon} from '../utils/line-icons';

/** What a chat's row shows from its log, once it is in. */
interface ChatInfo {
  /** What the person first said in it. */
  title: string | null;
  line: SessionLine | null;
  /** When the last thing happened in it. */
  at: Date | null;
}

/** The project's chats, grouped by what each is doing; one opens in the dock. */
export function ChatsScreen({projectId}: {projectId: string}) {
  const {data: chats} = useChats(projectId);
  const createChat = useCreateChat(projectId);
  const show = useChatDock(s => s.show);
  const dockOpen = useChatDock(s => s.open);
  const picked = useChatDock(s => s.chats[projectId]);
  const [infos, report] = useReports<ChatInfo>();
  const [error, setError] = useState<string | null>(null);
  const now = useNow();
  // The dock shows the chat picked, or else the newest.
  const docked = dockOpen
    ? (chats.find(c => c.id === picked) ?? chats.at(-1))?.id
    : undefined;

  async function newChat(): Promise<void> {
    setError(null);
    try {
      const made = await createChat.mutateAsync({projectId});
      show(projectId, made.id);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <ScreenBar
        cells={
          <WindowCell
            icon={Plus}
            label="New chat"
            tone="accent"
            onClick={newChat}
          />
        }
      >
        <PageTitle title="Chats" count={chats.length} />
      </ScreenBar>
      {chats.map(chat => (
        <ChatWatch
          key={chat.id}
          chat={chat}
          projectId={projectId}
          onReport={report}
        />
      ))}
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 px-20 pt-12 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
      {chats.length === 0 ? (
        <div className="px-48 pt-28 pb-40">
          <EmptyState
            icon={MessageSquare}
            title="No chats yet"
            action={
              <Button kind="primary" icon={Plus} onClick={newChat}>
                New chat
              </Button>
            }
          >
            Ask Claude Code about the project, or have it plan a task.
          </EmptyState>
        </div>
      ) : (
        <div className="pt-6 pb-20">
          <SlideList>
            {groupChats(chats).map(group => (
              <SlideIn key={group.status}>
                <ListGroup
                  icon={<Status status={group.status} iconOnly />}
                  title={group.title}
                  count={group.chats.length}
                >
                  <SlideList>
                    {group.chats.map(({chat, number}) => (
                      <SlideIn key={chat.id}>
                        <ChatRow
                          chat={chat}
                          number={number}
                          info={infos[chat.id]}
                          now={now}
                          open={chat.id === docked}
                          onOpen={() => show(projectId, chat.id)}
                        />
                      </SlideIn>
                    ))}
                  </SlideList>
                </ListGroup>
              </SlideIn>
            ))}
          </SlideList>
        </div>
      )}
    </>
  );
}

/**
 * Watches one chat's log for its row, and keeps what it is doing current in
 * the project's chats. It shows nothing itself.
 */
function ChatWatch({
  chat,
  projectId,
  onReport,
}: {
  chat: Chat;
  projectId: string;
  onReport: (id: string, info: ChatInfo) => void;
}) {
  const feed = useSessionFeed(chat.id, projectId);
  const items = useMemo(
    () => feedOf(feed.events, feed.draft),
    [feed.events, feed.draft],
  );
  useReport(onReport, chat.id, {
    title: firstWords(items),
    line: lineOf(items, feed.status),
    at: feed.events.at(-1)?.createdAt ?? null,
  });
  return null;
}

interface ChatRowProps {
  chat: Chat;
  /** Its number in the project, as in Chat 2. */
  number: number;
  info: ChatInfo | undefined;
  now: Date;
  /** It is the one the dock shows. */
  open: boolean;
  onOpen: () => void;
}

/** A chat in the Chats list: what it is doing, its number, first words, line, queue and age. */
function ChatRow({chat, number, info, now, open, onOpen}: ChatRowProps) {
  const line = info?.line;
  return (
    <ListRow
      glideId={`chat-${chat.id}`}
      icon={
        // It pulses once as it starts waiting on you.
        <Status
          key={chat.status}
          status={chat.status}
          iconOnly
          className={
            chat.status === 'waiting'
              ? 'motion-safe:animate-pulse-once'
              : undefined
          }
        />
      }
      id={`Chat ${number}`}
      title={info?.title ?? 'New chat'}
      open={open}
      onOpen={onOpen}
      line={
        line && (
          // A working line shimmers while the turn runs (React Bits' Shiny
          // Text, in EventLine), as in the dock.
          <EventLine
            tone={line.tone}
            icon={lineIcon(line.mark, line.tone)}
            {...(line.code !== undefined && {code: line.code})}
            id={line.id}
          >
            {line.text}
          </EventLine>
        )
      }
      meta={
        <>
          <span className="flex w-72 justify-end">
            {chat.queued.length > 0 && (
              <RowMeta
                icon={ListPlus}
              >{`${chat.queued.length} queued`}</RowMeta>
            )}
          </span>
          <span className="flex w-28 justify-end">
            <RowMeta>{ageOf(info?.at ?? chat.updatedAt, now)}</RowMeta>
          </span>
        </>
      }
    />
  );
}
