import {ChatEvent, ColumnMark, Icon, Markdown, Pictures, Verb} from '@tukod/ui';
import {
  ArrowRight,
  ArrowRightLeft,
  Ban,
  CircleX,
  Dot,
  Eraser,
  Flag,
  type LucideIcon,
  Play,
  Send,
  TriangleAlert,
} from 'lucide-react';
import {clockOf} from '@/components/chat-feed/ChatFeed';
import {sourceOf} from '@/utils/pictures/pictures';
import type {ColumnRef} from '@/utils/session-feed/feed';
import type {ActivityEntry, StoryEvent} from '../../utils/task/activity';
import {firstSentence} from '../../utils/task/first-sentence';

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

/**
 * What happened to it, as a line on the rail: the one place that says what
 * each kind of story event is drawn as.
 */
export function StoryLine({event, at}: {event: StoryEvent; at: Date}) {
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
        <ChatEvent icon={ArrowRightLeft} time={time}>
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
          icon={Flag}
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
 * What the workflow sent an agent, as one line: whom it went to and its first
 * sentence, and, on the first after its conversation was ended, that it starts
 * a new one. It opens to all of it.
 */
export function SentLine({
  sent,
}: {
  sent: Extract<ActivityEntry, {kind: 'sent'}>;
}) {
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
        {firstSentence(sent.text)}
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
