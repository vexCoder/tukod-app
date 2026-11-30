import {
  Button,
  EmptyState,
  EventLine,
  ListGroup,
  ListLayout,
  ListRow,
  PageTitle,
  ContextMeter,
  RowMeta,
  SlideIn,
  SlideList,
  Status,
  ContextMenu,
  MoreMenu,
} from '@tukod/ui';
import {ListPlus, MessageSquare, Plus} from 'lucide-react';
import {useMemo, useState} from 'react';
import {useChats, useSessionFeed} from '@/api/sessions';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useNow} from '@/hooks/use-now';
import {useReport, useReports} from '@/hooks/use-reports';
import {type Chat, messageOf} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {ageOf} from '@/utils/age';
import {type Usage, usageOf} from '@/utils/context/usage';
import {feedOf} from '@/utils/session-feed/feed';
import {lineOf, type SessionLine} from '@/utils/session-feed/line';
import {lineIcon} from '@/utils/session-feed/line-icons';
import {useCreateChat} from '../api/chats';
import {useChatActions} from '../hooks/use-chat-actions';
import {groupChats} from '../utils/groups';
import {chatName} from '../utils/name';

/** What a chat's row shows from its log, once it is in. */
interface ChatInfo {
  line: SessionLine | null;
  /** When the last thing happened in it. */
  at: Date | null;
  /** How full its agent's context last was. */
  usage: Usage | null;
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
      {/* A chat comes from the window bar's chat button and the chat's own +. */}
      <ScreenBar>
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
      <ListLayout
        notice={error}
        empty={
          chats.length === 0 && (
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
          )
        }
      >
        <SlideList>
          {groupChats(chats).map(group => (
            <SlideIn key={group.status}>
              <ListGroup
                icon={<Status status={group.status} iconOnly />}
                title={group.title}
                count={group.chats.length}
              >
                <SlideList>
                  {group.chats.map(({chat}) => (
                    <SlideIn key={chat.id}>
                      <ChatRow
                        chat={chat}
                        chats={chats}
                        projectId={projectId}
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
      </ListLayout>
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
    line: lineOf(items, feed.status),
    at: feed.events.at(-1)?.createdAt ?? null,
    usage: usageOf(feed.events),
  });
  return null;
}

interface ChatRowProps {
  chat: Chat;
  /** The project's chats, for where the dock goes once this one is deleted. */
  chats: readonly Chat[];
  projectId: string;
  info: ChatInfo | undefined;
  now: Date;
  /** It is the one the dock shows. */
  open: boolean;
  onOpen: () => void;
}

/**
 * A chat in the Chats list: what it is doing, its name, line, queue and age,
 * and its menu, from `…` while hovered or a right-click.
 */
function ChatRow({
  chat,
  chats,
  projectId,
  info,
  now,
  open,
  onOpen,
}: ChatRowProps) {
  const line = info?.line;
  const actions = useChatActions(chat, projectId, chats);
  return (
    <>
      <ContextMenu actions={actions.items}>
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
          title={chatName(chat)}
          muted={chat.title === null}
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
              <RowMeta width={72} icon={ListPlus}>
                {chat.queued.length > 0 ? `${chat.queued.length} queued` : null}
              </RowMeta>
              <ContextMeter
                usage={info?.usage ?? null}
                className="w-64 shrink-0"
              />
              <RowMeta width={28}>
                {ageOf(info?.at ?? chat.updatedAt, now)}
              </RowMeta>
            </>
          }
          actions={<MoreMenu label="Chat actions" actions={actions.items} />}
        />
      </ContextMenu>
      {actions.dialogs}
    </>
  );
}
