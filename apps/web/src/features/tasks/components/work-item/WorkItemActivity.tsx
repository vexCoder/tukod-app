import {
  Activity,
  ChatEvent,
  ColumnMark,
  Composer,
  Icon,
  Markdown,
  Pictures,
  Message,
  OpenQuestion,
  Verb,
} from '@tukod/ui';
import {
  ArrowRight,
  Ban,
  CircleX,
  Eraser,
  type LucideIcon,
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
  type BoardWorkItem,
  messageOf,
  type SessionStatus,
  type Task,
  type WorkflowAgent,
} from '@/lib/api';
import {agentName} from '@/utils/context/who';
import {feedOf, type ColumnRef} from '@/utils/session-feed/feed';
import {
  useAnswerQuestion,
  useCommentOnWorkItem,
  useWorkItemEvents,
} from '../../api/work-items';
import {useFollowBottom} from '../../hooks/use-follow-bottom';
import {useLockedBy} from '../../hooks/read-only';
import {openQuestionsOf} from '../../utils/board/one-line';
import {
  type ActivityEntry,
  activityOf,
  mergedEvents,
  type StoryEvent,
} from '../../utils/work-item/activity';
import {withoutAsks} from '../../utils/work-item/asks';
import {agentOf} from '../../utils/work-item/properties';

export interface WorkItemActivityProps {
  task: Task;
  item: BoardWorkItem;
  /** Its board's named agents, to name each session's, and their coding agents. */
  agents: ReadonlyArray<Pick<WorkflowAgent, 'id' | 'name' | 'agent'>>;
  /** What each of its sessions' streams has told so far. */
  feeds: Readonly<Record<string, SessionFeed>>;
}

/** What the work item's agents most need the person for: waiting on them, else working. */
function statusOf(item: BoardWorkItem): SessionStatus {
  if (item.sessions.some(s => s.status === 'waiting')) return 'waiting';
  return item.sessions.some(s => s.status === 'working') ? 'working' : 'idle';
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
        `${event.agent} got stuck: ${event.message}`,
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
            {`Workflow cleared ${event.agent}'s session`}
          </span>
          <span className="truncate text-body text-faint">
            the next Send to it starts a new conversation
          </span>
        </ChatEvent>
      );
  }
}

/**
 * Whom a Send of the workflow went to, like `Send → Reviewer`, and, on the
 * first after its session was cleared, a chip saying it starts a new
 * conversation.
 */
function SentTo({to, fresh}: {to: string; fresh: boolean}) {
  return (
    <span className="flex min-w-0 items-center gap-6">
      <span className="truncate text-body">{`Send → ${to}`}</span>
      {fresh && (
        <span className="flex shrink-0 items-center gap-6 border border-edge px-6 py-1 text-caption text-muted">
          <Icon icon={Eraser} size={12} />
          new conversation
        </span>
      )}
    </span>
  );
}

/** The activity's entries, what happened in a row joined on one rail. */
function Entries({
  entries,
  readOnly,
  onAnswer,
}: {
  entries: readonly ActivityEntry[];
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
          ) : null,
        )}
      </Activity>,
    );
    rail = [];
  };
  for (const entry of entries) {
    if (entry.kind === 'event') {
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
          {...(entry.to !== undefined && {
            about: <SentTo to={entry.to} fresh={entry.fresh ?? false} />,
          })}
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
        onAnswer={onAnswer}
      />,
    );
  }
  endRail();
  return <>{out}</>;
}

/**
 * The work item's activity, in the chat's style: what was said to its
 * agents and by whom (your comments as You, what the workflow sent as
 * Workflow), each named agent's work as itself, like `Build · Claude Code`,
 * its moves on the rail, its open questions, and a box to comment.
 */
export function WorkItemActivity({
  task,
  item,
  agents,
  feeds,
}: WorkItemActivityProps) {
  const {data: listed} = useWorkItemEvents(task.id, item.number);
  const comment = useCommentOnWorkItem(task);
  const stop = useStopSession();
  const answerPermission = useAnswerPermission();
  const answerQuestion = useAnswerQuestion(task.id);
  const locked = useLockedBy();
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const draft = usePictureDraft(item.id, setError);
  const thread = useRef<HTMLDivElement>(null);
  useFollowBottom(thread);

  const nameOf = (sessionId: string) => {
    const session = item.sessions.find(s => s.id === sessionId);
    return session ? agentOf(session, agents) : 'Agent';
  };
  const events = mergedEvents(
    listed,
    item.sessions.map(s => ({
      sessionId: s.id,
      author: agentOf(s, agents),
      events: feeds[s.id]?.events ?? [],
      draft: feeds[s.id]?.draft ?? null,
    })),
  );
  const profileOf = (sessionId: string) => {
    const session = item.sessions.find(s => s.id === sessionId);
    if (session) return agentName(session.agent);
    // A cleared session is no longer the item's: its named agent's coding agent names it.
    const author = events.find(e => e.sessionId === sessionId)?.author;
    const agent = agents.find(a => a.name === author);
    return agent ? agentName(agent.agent) : null;
  };
  const drafting = item.sessions.find(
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
  const questions = openQuestionsOf(events);
  const current =
    item.sessions.find(s => s.status !== 'idle') ?? item.sessions.at(-1);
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
        {questions.map(question => {
          const who = `${nameOf(question.sessionId)} on W${item.number}`;
          return (
            <OpenQuestion
              key={question.number}
              number={question.number}
              text={question.text}
              multiple={question.multiple}
              options={question.options.map(o => ({
                label: o.label,
                ...(o.description !== null && {description: o.description}),
              }))}
              askedBy={who}
              time={clockOf(question.at)}
              answersTo={who}
              disabled={locked !== null}
              onAnswer={({chosen, words}) =>
                answerQuestion
                  .mutateAsync({
                    taskId: task.id,
                    number: question.number,
                    answer: {
                      ...(chosen.length > 0 && {options: chosen}),
                      ...(words !== '' && {text: words}),
                    },
                  })
                  .catch(fail)
              }
            />
          );
        })}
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
          The task is approved: its folders are gone.
        </p>
      ) : (
        // A comment goes in at once; the workflow passes it on.
        <Composer
          boxed
          interrupts
          status={statusOf(item)}
          value={text}
          onValueChange={setText}
          placeholder="Leave a comment…"
          workingHint="it goes in at once; the workflow passes it on"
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
                number: item.number,
                text: said,
                ...(images.length > 0 && {images}),
              });
              draft.clear();
            } catch (e) {
              fail(e);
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
