import {
  Activity,
  ChatEvent,
  ColumnMark,
  Composer,
  Icon,
  Markdown,
  Pictures,
  Message,
  Verb,
} from '@tukod/ui';
import {
  ArrowRight,
  Ban,
  CircleCheck,
  CircleX,
  Dot,
  Eraser,
  type LucideIcon,
  Play,
  Send,
  TriangleAlert,
} from 'lucide-react';
import {Fragment, type ReactNode, useRef, useState} from 'react';
import {
  type SessionFeed,
  useAnswerPermission,
  useStopSession,
} from '@/api/sessions';
import {ChatFeed, clockOf} from '@/components/chat-feed/ChatFeed';
import {usePictureDraft} from '@/hooks/use-picture-draft';
import {sourceOf} from '@/utils/pictures/pictures';
import {
  type BoardTask,
  messageOf,
  type SessionStatus,
  type WorkflowAgent,
} from '@/lib/api';
import {agentName} from '@/utils/context/who';
import {feedOf, type ColumnRef} from '@/utils/session-feed/feed';
import {useAnswerer, useCommentOnTask, useTaskEvents} from '../../api/activity';
import {useFollowBottom} from '../../hooks/use-follow-bottom';
import {useLockedBy} from '../../hooks/read-only';
import {
  type ActivityEntry,
  activityOf,
  mergedEvents,
  type StoryEvent,
} from '../../utils/task/activity';
import {withoutAsks} from '../../utils/task/asks';
import {agentOf} from '../../utils/task/properties';

export interface TaskActivityProps {
  task: BoardTask;
  /** Its board's named agents, to name each session's, and their coding agents. */
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name' | 'agent'>>;
  /** What each of its sessions' streams has told so far. */
  feeds: Readonly<Record<string, SessionFeed>>;
}

/** What the comment box says: who will answer, and how to ask another. */
function placeholderFor(answerer: string | null | undefined): string {
  if (answerer === undefined) return 'Leave a comment…';
  return answerer === null
    ? 'Leave a comment… The workflow has no agent to answer it'
    : `Leave a comment: ${answerer} will answer. @name another agent to ask them…`;
}

/** What the task's agents most need the person for: waiting on them, else working. */
function statusOf(task: BoardTask): SessionStatus {
  if (task.sessions.some(s => s.status === 'waiting')) return 'waiting';
  return task.sessions.some(s => s.status === 'working') ? 'working' : 'idle';
}

/** A column a move names: its colour's mark beside its name, when the event says it. */
function ColumnName({column}: {column: ColumnRef}) {
  return column.color === null ? (
    <span className="shrink-0 text-fg-soft">{column.name}</span>
  ) : (
    <ColumnMark color={column.color} className="shrink-0 text-fg-soft">
      {column.name}
    </ColumnMark>
  );
}

/** A work item a line names: its number, then its title. */
function ItemName({number, title}: {number: number; title: string}) {
  return (
    <>
      <span className="shrink-0 font-mono text-small text-faint">
        W{number}
      </span>
      <span className="truncate text-body text-fg-soft">{title}</span>
    </>
  );
}

/** What happened to it, as a line on the rail. */
function StoryLine({event, at}: {event: StoryEvent; at: Date}) {
  const time = clockOf(at);
  const line = (icon: LucideIcon, tone: string, text: string) => (
    <ChatEvent icon={icon} tone={tone} time={time}>
      <span
        className={
          tone === 'text-failed'
            ? 'truncate text-failed/80'
            : 'truncate text-needs-you/80'
        }
      >
        {text}
      </span>
    </ChatEvent>
  );
  switch (event.type) {
    case 'moved':
      return (
        <ChatEvent icon={ArrowRight} time={time}>
          <Verb>{`${event.by} moved it`}</Verb>
          {event.from && (
            <>
              <ColumnName column={event.from} />
              <ArrowRight
                size={12}
                aria-hidden
                className="shrink-0 text-faint"
              />
            </>
          )}
          <ColumnName column={event.to} />
        </ChatEvent>
      );
    case 'refused':
      return line(
        Ban,
        'text-failed',
        `Move to ${event.to} refused: ${event.message}`,
      );
    case 'stuck':
      return line(
        CircleX,
        'text-failed',
        `${event.agent} failed: ${event.message}`,
      );
    case 'loop':
      return line(
        TriangleAlert,
        'text-needs-you',
        `Stopped after ${event.rounds} rounds`,
      );
    case 'cleared':
      return (
        <ChatEvent icon={Eraser} time={time}>
          <span className="shrink-0 text-body text-fg-soft">
            {`Workflow ended ${event.agent}'s conversation`}
          </span>
          <span className="truncate text-body text-faint">
            the next message to it starts a new one
          </span>
        </ChatEvent>
      );
    case 'item_started':
      return (
        <ChatEvent icon={Play} time={time}>
          <Verb>{`${event.agent} started`}</Verb>
          <ItemName number={event.number} title={event.title} />
        </ChatEvent>
      );
    case 'item_finished':
      return (
        <ChatEvent
          icon={CircleCheck}
          time={time}
          {...(event.outcome !== '' && {
            detail: <Markdown text={event.outcome} />,
          })}
        >
          <Verb>Done with</Verb>
          <ItemName number={event.number} title={event.title} />
        </ChatEvent>
      );
    case 'note':
      return event.tone === 'quiet' ? (
        <ChatEvent icon={Dot} time={time}>
          <span className="truncate text-body text-fg-soft">{event.text}</span>
        </ChatEvent>
      ) : event.tone === 'failed' ? (
        line(CircleX, 'text-failed', event.text)
      ) : (
        line(TriangleAlert, 'text-needs-you', event.text)
      );
  }
}

/**
 * What the workflow sent an agent, as one line: whom it went to and how it
 * starts, and, on the first after its conversation was ended, that it starts
 * a new one. It opens to all of it.
 */
function SentLine({sent}: {sent: Extract<ActivityEntry, {kind: 'sent'}>}) {
  return (
    <ChatEvent
      icon={Send}
      time={clockOf(sent.at)}
      detail={
        <div className="text-message break-words text-fg-soft">
          <Markdown text={sent.text} />
          {sent.images && (
            <Pictures sources={sent.images.map(sourceOf)} className="mt-6" />
          )}
        </div>
      }
    >
      <Verb>{`Workflow → ${sent.to}`}</Verb>
      <span className="truncate text-body text-fg-soft">
        {sent.text.trim().split('\n')[0]}
      </span>
      {sent.fresh && (
        <span className="flex shrink-0 items-center gap-6 border border-edge px-6 py-1 text-caption text-muted">
          <Icon icon={Eraser} size={12} />
          new conversation
        </span>
      )}
    </ChatEvent>
  );
}

/** The activity's entries, what happened in a row joined on one rail. */
function Entries({
  entries,
  agentIdOf,
  readOnly,
  onAnswer,
}: {
  entries: readonly ActivityEntry[];
  /** The coding agent a session runs on, for its logo. */
  agentIdOf: (sessionId: string) => string | undefined;
  readOnly: boolean;
  onAnswer: (toolCallId: string, decision: 'allow' | 'reject') => unknown;
}) {
  const out: ReactNode[] = [];
  let rail: ActivityEntry[] = [];
  const endRail = () => {
    if (rail.length === 0) return;
    out.push(
      <Activity key={`rail-${rail[0]!.id}`}>
        {rail.map(entry =>
          entry.kind === 'event' ? (
            <Fragment key={entry.id}>
              <StoryLine event={entry.event} at={entry.at} />
            </Fragment>
          ) : entry.kind === 'sent' ? (
            <SentLine key={entry.id} sent={entry} />
          ) : null,
        )}
      </Activity>,
    );
    rail = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'event' || entry.kind === 'sent') {
      rail.push(entry);
      continue;
    }
    endRail();
    if (entry.kind === 'said') {
      out.push(
        <Message
          key={entry.id}
          kind={entry.mine ? 'you' : 'board'}
          author={entry.author}
          {...(entry.asks && {about: 'asked for changes'})}
          time={clockOf(entry.at)}
        >
          {entry.mine ? (
            entry.text !== '' && (
              <p className="whitespace-pre-wrap">{entry.text}</p>
            )
          ) : (
            <Markdown text={entry.text} />
          )}
          {entry.images && (
            <Pictures sources={entry.images.map(sourceOf)} className="mt-6" />
          )}
        </Message>,
      );
      continue;
    }
    const items = feedOf(entry.events, entry.draft);
    out.push(
      <ChatFeed
        key={entry.id}
        // What a stopped agent asked to run and never heard back on isn't shown.
        items={readOnly ? withoutAsks(items) : items}
        agent={entry.author}
        agentId={agentIdOf(entry.sessionId)}
        onAnswer={onAnswer}
      />,
    );
  }
  endRail();
  return <>{out}</>;
}

/**
 * The task's activity, in the chat's style: what was said to its agents and
 * by whom (your comments as You, what the workflow sent as a line), each
 * named agent's work as itself, like `Build · Claude Code`, its moves and
 * its work items on the rail, and a box to comment, which says who answers.
 */
export function TaskActivity({task, agents, feeds}: TaskActivityProps) {
  const {data: listed} = useTaskEvents(task.id);
  const comment = useCommentOnTask(task.id);
  const answerer = useAnswerer(task.id);
  const stop = useStopSession();
  const answerPermission = useAnswerPermission();
  const locked = useLockedBy();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const draft = usePictureDraft(task.id, setError);
  const thread = useRef<HTMLDivElement>(null);
  useFollowBottom(thread);

  const events = mergedEvents(
    listed,
    task.sessions.map(s => ({
      sessionId: s.id,
      author: agentOf(s, agents),
      events: feeds[s.id]?.events ?? [],
      draft: feeds[s.id]?.draft ?? null,
    })),
  );
  const agentIdOf = (sessionId: string) => {
    const session = task.sessions.find(s => s.id === sessionId);
    if (session) return session.agent;
    // A cleared session is no longer the task's: its named agent's coding agent names it.
    const author = events.find(e => e.sessionId === sessionId)?.author;
    return agents.find(a => a.name === author)?.agent;
  };
  const profileOf = (sessionId: string) => {
    const id = agentIdOf(sessionId);
    return id === undefined ? null : agentName(id);
  };
  const drafting = task.sessions.find(
    s => s.status !== 'idle' && feeds[s.id]?.draft,
  );
  const entries = activityOf(events, {
    profileOf,
    draft: drafting
      ? {
          sessionId: drafting.id,
          author: agentOf(drafting, agents),
          chunk: feeds[drafting.id]!.draft!,
        }
      : null,
  });
  const current =
    task.sessions.find(s => s.status !== 'idle') ?? task.sessions.at(-1);
  const fail = (e: unknown) => setError(messageOf(e));

  /** The session that asked to run the tool call, to answer it. */
  const askerOf = (toolCallId: string) =>
    events.find(
      e =>
        e.type === 'permission_asked' &&
        (e.data as {toolCallId?: unknown} | null)?.toolCallId === toolCallId,
    )?.sessionId;

  return (
    <section aria-label="Activity" className="flex flex-col gap-10">
      <h2 className="text-body font-semibold text-fg-soft">Activity</h2>
      <div
        ref={thread}
        role="log"
        aria-label="Thread"
        className="flex flex-col gap-12 pt-6"
      >
        {entries.length === 0 ? (
          <p className="text-small text-faint">
            Nothing yet: what its agents do shows here once one starts on it.
          </p>
        ) : (
          <Entries
            entries={entries}
            agentIdOf={agentIdOf}
            readOnly={locked !== null}
            onAnswer={(toolCallId, decision) => {
              const sessionId = askerOf(toolCallId);
              if (!sessionId) return;
              return answerPermission
                .mutateAsync({sessionId, toolCallId, decision})
                .catch(fail);
            }}
          />
        )}
      </div>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
      {locked === 'cancelled' ? (
        <p className="text-small text-faint">
          Its agents are stopped. Restore the task to comment.
        </p>
      ) : locked === 'approved' ? (
        <p className="text-small text-faint">
          The task is approved: its folder is gone.
        </p>
      ) : (
        // A comment goes in at once, and an agent answers it.
        <Composer
          boxed
          interrupts
          status={statusOf(task)}
          value={text}
          onValueChange={setText}
          placeholder={placeholderFor(answerer)}
          workingHint="it goes in at once; a busy agent answers after its turn"
          files={draft.files}
          onRemoveFile={draft.remove}
          onAddFiles={files => {
            setError(null);
            void draft.add(files);
          }}
          onSend={async said => {
            setError(null);
            const images = draft.pictures;
            try {
              await comment.mutateAsync({
                taskId: task.id,
                text: said,
                ...(images.length > 0 && {images}),
              });
              draft.clear();
            } catch (e) {
              fail(e);
              // Not sent: it stays in the box.
              throw e;
            }
          }}
          onStop={() =>
            current && stop.mutateAsync({sessionId: current.id}).catch(fail)
          }
        />
      )}
    </section>
  );
}
