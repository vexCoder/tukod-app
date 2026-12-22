import {
  Activity,
  ChatEvent,
  ColumnMark,
  Command,
  FactTag,
  Markdown,
  Message,
  Mono,
  Output,
  PermissionPrompt,
  Pictures,
  PlanSteps,
  Thinking,
  Took,
  Verb,
} from '@tukod/ui';
import {useNow} from '@/hooks/use-now';
import {sourceOf} from '@/utils/pictures/pictures';
import {
  Brain,
  Check,
  CircleCheck,
  CircleStop,
  CircleX,
  FileText,
  FlaskConical,
  Globe,
  ListTodo,
  LoaderCircle,
  type LucideIcon,
  MessageCircleQuestion,
  Pencil,
  Search,
  ShieldCheck,
  ShieldX,
  SquareTerminal,
  Trash2,
  Wrench,
  ArrowRight,
  X,
} from 'lucide-react';
import {Fragment} from 'react';
import type {
  ActivityItem,
  ColumnRef,
  FeedItem,
  NoteShows,
  ToolKind,
} from '@/utils/session-feed/feed';
import {runsOf, shownFeed, type ToolRun} from '@/utils/session-feed/runs';
import {factOf} from '@/utils/session-feed/where';

const TOOL_ICONS: Record<ToolKind, LucideIcon> = {
  read: FileText,
  edit: Pencil,
  delete: Trash2,
  move: ArrowRight,
  search: Search,
  execute: SquareTerminal,
  think: Brain,
  fetch: Globe,
  switch_mode: Wrench,
  other: Wrench,
};

/** `14:07`, as the chat shows when something was said. */
export function clockOf(at: Date): string {
  return at.toLocaleTimeString('en-GB', {hour: '2-digit', minute: '2-digit'});
}

/** `6s` or `1m 4s`, as the chat shows how long something took. */
export function tookOf(ms: number): string {
  const seconds = Math.max(0, Math.round(ms / 1000));
  if (seconds < 60) return `${seconds}s`;
  return `${Math.floor(seconds / 60)}m ${seconds % 60}s`;
}

/** A column an event names: its colour's mark beside its name, when the event says it. */
function ColumnName({column}: {column: ColumnRef}) {
  return column.color === null ? (
    <span className="shrink-0 text-fg-soft">{column.name}</span>
  ) : (
    <ColumnMark color={column.color} className="shrink-0 text-fg-soft">
      {column.name}
    </ColumnMark>
  );
}

/** From one column to the other, each with its mark. */
function Columns({from, to}: {from: ColumnRef; to: ColumnRef}) {
  return (
    <>
      <ColumnName column={from} />
      <ArrowRight size={12} aria-hidden className="shrink-0 text-faint" />
      <ColumnName column={to} />
    </>
  );
}

/** The lines an edit added and removed, like `+12 −3`. */
function DiffCount({added, removed}: {added: number; removed: number}) {
  return (
    <span
      aria-label={`${added} lines added, ${removed} removed`}
      className="flex shrink-0 items-center gap-4 font-mono text-caption"
    >
      <span className="text-done">+{added}</span>
      <span className="text-failed">−{removed}</span>
    </span>
  );
}

/** A note of the board's that says more than its words: its own line. */
function ShownNote({
  shows,
  item,
  time,
}: {
  shows: NoteShows;
  item: Extract<ActivityItem, {kind: 'note'}>;
  time: string;
}) {
  switch (shows.kind) {
    case 'move':
      return item.tone === 'failed' ? (
        <ChatEvent icon={CircleX} tone="text-failed" time={time}>
          <Columns from={shows.from} to={shows.to} />
          <span className="truncate text-failed/80">{item.text}</span>
        </ChatEvent>
      ) : (
        <ChatEvent icon={ArrowRight} time={time}>
          <Verb>Moved</Verb>
          <Columns from={shows.from} to={shows.to} />
        </ChatEvent>
      );
    case 'check': {
      const passed = shows.exitCode === 0;
      return (
        <ChatEvent
          icon={SquareTerminal}
          tone={passed ? 'text-done' : 'text-failed'}
          time={time}
          detail={
            shows.output === '' ? undefined : (
              <Output lines={shows.output.split('\n').map(text => ({text}))} />
            )
          }
        >
          <span
            className={
              passed ? 'shrink-0 text-muted' : 'shrink-0 text-failed/80'
            }
          >
            {passed
              ? 'Check passed'
              : shows.timedOut
                ? 'Check took too long'
                : 'Check failed'}
          </span>
          <Command>{shows.command}</Command>
          {!passed && !shows.timedOut && shows.exitCode !== null && (
            <Took>{`exit ${shows.exitCode}`}</Took>
          )}
        </ChatEvent>
      );
    }
    case 'answered':
      return (
        <ChatEvent icon={MessageCircleQuestion} time={time}>
          <span className="shrink-0 font-semibold text-fg-soft">
            {`Q${shows.number} answered →`}
          </span>
          <span className="truncate text-muted">{shows.answer}</span>
        </ChatEvent>
      );
    case 'marked':
      return (
        <ChatEvent
          icon={FlaskConical}
          tone={shows.passed ? 'text-done' : 'text-failed'}
          time={time}
        >
          <span className="shrink-0 text-muted">
            {`Marked T${shows.number} `}
            <span className={shows.passed ? 'text-done' : 'text-failed'}>
              {shows.passed ? '✓' : '✗'}
            </span>
          </span>
          {shows.note !== null && (
            <span className="truncate text-faint">{shows.note}</span>
          )}
        </ChatEvent>
      );
  }
}

/**
 * Calls to the same tool, one after another, as one line: what they said and
 * how many worked, a spinner while one still runs. It opens to each call.
 */
function RunLine({run}: {run: ToolRun}) {
  return (
    <ChatEvent
      icon={TOOL_ICONS[run.tool]}
      detail={
        <Activity>
          {run.calls.map(call => (
            <Fragment key={call.id}>
              <Line item={call} />
            </Fragment>
          ))}
        </Activity>
      }
    >
      {run.verb && <Verb>{run.verb}</Verb>}
      {run.tool === 'execute' ? (
        <Command>{run.target}</Command>
      ) : (
        <Mono>{run.target}</Mono>
      )}
      <span className="shrink-0 font-mono text-caption text-faint">
        {run.calls.length}
      </span>
      {run.running ? (
        <LoaderCircle
          aria-label="running"
          size={12}
          className="shrink-0 animate-spin text-working"
        />
      ) : (
        <Check aria-label="done" size={12} className="shrink-0 text-done" />
      )}
    </ChatEvent>
  );
}

function Line({item, onAnswer}: {item: ActivityItem; onAnswer?: Answer}) {
  const time = clockOf(item.at);
  switch (item.kind) {
    case 'thought':
      return (
        <ChatEvent
          icon={Brain}
          detail={<p className="text-small text-faint italic">{item.text}</p>}
        >
          <span className="text-faint italic">
            {item.ms === null ? 'Thought' : `Thought for ${tookOf(item.ms)}`}
          </span>
        </ChatEvent>
      );
    case 'tool': {
      const mark =
        item.status === 'running' ? (
          <LoaderCircle
            aria-label="running"
            size={12}
            className="shrink-0 animate-spin text-working"
          />
        ) : item.status === 'failed' ? (
          <X aria-label="failed" size={12} className="shrink-0 text-failed" />
        ) : (
          <Check aria-label="done" size={12} className="shrink-0 text-done" />
        );
      const what = (
        <>
          {item.verb && <Verb>{item.verb}</Verb>}
          {item.tool === 'execute' ? (
            <Command>{item.target}</Command>
          ) : (
            <Mono>{item.target}</Mono>
          )}
          {item.diff && <DiffCount {...item.diff} />}
          {mark}
        </>
      );
      return (
        <ChatEvent
          icon={TOOL_ICONS[item.tool]}
          tone={item.status === 'failed' ? 'text-failed' : undefined}
          detail={
            item.output ? (
              <Output lines={item.output.split('\n').map(text => ({text}))} />
            ) : undefined
          }
        >
          {what}
        </ChatEvent>
      );
    }
    case 'permission':
      if (item.answer === null) {
        return (
          <PermissionPrompt
            command={item.title}
            onAllow={() => onAnswer?.(item.toolCallId, 'allow')}
            onReject={() => onAnswer?.(item.toolCallId, 'reject')}
          />
        );
      }
      return (
        <ChatEvent
          icon={item.answer === 'allow' ? ShieldCheck : ShieldX}
          tone={item.answer === 'allow' ? 'text-done' : 'text-faint'}
          time={time}
        >
          <Verb>
            {item.answer === 'allow'
              ? 'Allowed'
              : item.answer === 'reject'
                ? 'Rejected'
                : 'Not answered'}
          </Verb>
          <Command>{item.title}</Command>
        </ChatEvent>
      );
    case 'plan':
      return (
        <ChatEvent
          icon={ListTodo}
          detail={<PlanSteps steps={item.steps} />}
          defaultOpen
        >
          <Verb>Plan</Verb>
          <Took>{`${item.steps.filter(s => s.state === 'done').length}/${item.steps.length}`}</Took>
        </ChatEvent>
      );
    case 'end':
      return (
        <ChatEvent
          icon={item.stopped ? CircleStop : CircleCheck}
          tone={item.stopped ? 'text-faint' : 'text-done'}
        >
          <span className="text-fg-soft">
            {item.stopped ? 'Stopped' : 'Done'}
          </span>
          <span className="text-faint">
            {[
              item.ms === null ? null : tookOf(item.ms),
              item.tools > 0
                ? `${item.tools} tool call${item.tools === 1 ? '' : 's'}`
                : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </span>
        </ChatEvent>
      );
    case 'failed':
      return (
        <ChatEvent icon={CircleX} tone="text-failed" time={time}>
          <span className="text-failed/80">{item.message}</span>
        </ChatEvent>
      );
    case 'note':
      if (item.shows) {
        return <ShownNote shows={item.shows} item={item} time={time} />;
      }
      return (
        <ChatEvent
          icon={
            item.tone === 'failed'
              ? CircleX
              : item.tone === 'needs-you'
                ? MessageCircleQuestion
                : ArrowRight
          }
          tone={
            item.tone === 'failed'
              ? 'text-failed'
              : item.tone === 'needs-you'
                ? 'text-needs-you'
                : undefined
          }
          time={time}
        >
          <span
            className={
              item.tone === 'failed'
                ? 'text-failed/80'
                : item.tone === 'needs-you'
                  ? 'text-needs-you/80'
                  : 'text-muted'
            }
          >
            {item.text}
          </span>
        </ChatEvent>
      );
  }
}

type Answer = (toolCallId: string, decision: 'allow' | 'reject') => unknown;

export interface ChatFeedProps {
  items: readonly FeedItem[];
  /** Who the agent is, like `Claude Code`. */
  agent?: string;
  /** The coding agent it runs on, like `claude-code`, for its logo. */
  agentId?: string;
  /**
   * The work item whose agent speaks, by number, when the chat is a work
   * item's: its words read as another agent's, like `Claude Code on W1`.
   */
  workItem?: number;
  /** Answers a permission question the agent waits on. */
  onAnswer?: Answer;
}

/** A chat's messages and the activity between them, oldest first. */
export function ChatFeed({
  items,
  agent = 'Claude Code',
  agentId,
  workItem,
  onAnswer,
}: ChatFeedProps) {
  return (
    <>
      {shownFeed(items).map(item => {
        switch (item.kind) {
          case 'you':
            return (
              <Message
                key={item.id}
                kind="you"
                author="You"
                time={clockOf(item.at)}
                // Only a fact asked about shows; the page went to the agent unseen.
                where={
                  item.where !== null && factOf(item.where) !== null ? (
                    <FactTag factKey={factOf(item.where)!} />
                  ) : undefined
                }
              >
                {item.text !== '' && (
                  <p className="whitespace-pre-wrap">{item.text}</p>
                )}
                {item.images && (
                  <Pictures
                    sources={item.images.map(sourceOf)}
                    className="mt-6"
                  />
                )}
              </Message>
            );
          case 'board':
            return (
              <Message
                key={item.id}
                kind="board"
                author={item.from}
                about="instructions"
                time={clockOf(item.at)}
              >
                <Markdown text={item.text} />
                {item.images && (
                  <Pictures
                    sources={item.images.map(sourceOf)}
                    className="mt-6"
                  />
                )}
              </Message>
            );
          case 'agent':
            return (
              <Message
                key={item.id}
                kind={workItem === undefined ? 'agent' : 'other'}
                author={
                  workItem === undefined ? agent : `${agent} on W${workItem}`
                }
                agent={agentId}
                time={item.at ? clockOf(item.at) : undefined}
                thinking={item.streaming}
              >
                <Markdown text={item.text} />
              </Message>
            );
          case 'thinking':
            return (
              <Activity key={item.id}>
                <ThinkingNow since={item.since} thought={item.text} />
              </Activity>
            );
          case 'activity':
            return (
              <Activity key={item.id}>
                {runsOf(item.items).map(line => (
                  <Fragment key={line.id}>
                    {line.kind === 'run' ? (
                      <RunLine run={line} />
                    ) : (
                      <Line item={line} onAnswer={onAnswer} />
                    )}
                  </Fragment>
                ))}
              </Activity>
            );
        }
      })}
    </>
  );
}

/** The agent thinking, its time counting up each second. */
function ThinkingNow({since, thought}: {since: Date | null; thought: string}) {
  const now = useNow(1000);
  return (
    <Thinking
      took={
        since ? tookOf(Math.max(0, now.getTime() - since.getTime())) : undefined
      }
      thought={thought}
    />
  );
}
