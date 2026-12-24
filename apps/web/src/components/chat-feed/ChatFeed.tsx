import {
  Activity,
  CallFold,
  CallLine,
  ChangeDetail,
  ChatEvent,
  ColumnMark,
  Command,
  CommandDetail,
  FactTag,
  FileDetail,
  Folded,
  GivenAnswers,
  Markdown,
  MarkdownDetail,
  Message,
  Output,
  Part,
  PermissionPrompt,
  Pictures,
  PlanSteps,
  Thinking,
  TextAction,
  TextDetail,
  Thought,
  Took,
  Verb,
} from '@tukod/ui';
import {useNow} from '@/hooks/use-now';
import {sourceOf} from '@/utils/pictures/pictures';
import {
  Archive,
  ArrowRight,
  ArrowRightLeft,
  Ban,
  BookOpen,
  Bot,
  Brain,
  Check,
  CircleCheck,
  CircleHelp,
  CirclePause,
  CircleStop,
  CircleX,
  Eye,
  FilePlus,
  FileText,
  FlaskConical,
  Globe,
  ListTodo,
  type LucideIcon,
  MessageSquare,
  Pencil,
  Play,
  Plug,
  Plus,
  Search,
  ShieldCheck,
  ShieldX,
  SquareTerminal,
  Trash2,
  Wrench,
} from 'lucide-react';
import type {CallIcon} from '@/utils/session-feed/call-words';
import type {
  ActivityItem,
  CallOpens,
  ColumnRef,
  FeedItem,
  NoteShows,
} from '@/utils/session-feed/feed';
import {
  type ActivityLine,
  type AskedFold,
  linesOf,
  shownFeed,
  type ToolFold,
  type ToolRun,
} from '@/utils/session-feed/runs';
import {factOf} from '@/utils/session-feed/where';

const CALL_ICONS: Record<CallIcon, LucideIcon> = {
  command: SquareTerminal,
  file: FileText,
  new_file: FilePlus,
  change: Pencil,
  delete: Trash2,
  move: ArrowRightLeft,
  search: Search,
  web: Globe,
  helper: Bot,
  skill: BookOpen,
  stop: CircleStop,
  app: Plug,
  see: Eye,
  add: Plus,
  test: FlaskConical,
  ask: CircleHelp,
  check: Check,
  comment: MessageSquare,
  archive: Archive,
  pause: CirclePause,
  start: Play,
  plan: ListTodo,
  think: Brain,
  no: Ban,
  tool: Wrench,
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

/** The lines an edit added and removed, like `+12 −3`, or only the one it did. */
function DiffCount({added, removed}: {added: number; removed: number}) {
  return (
    <span
      aria-label={`${added} lines added, ${removed} removed`}
      className="flex shrink-0 items-center gap-4 font-mono text-caption"
    >
      {added > 0 && <span className="text-done">+{added}</span>}
      {removed > 0 && <span className="text-failed">−{removed}</span>}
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
    case 'asked':
      return shows.answer === null ? (
        <AskedOpen {...shows} time={time} />
      ) : (
        <ChatEvent icon={CircleCheck} tone="text-done" time={time}>
          <Verb>Asked</Verb>
          <span className="shrink-0 font-mono text-faint">Q{shows.number}</span>
          <span className="truncate text-fg-soft">{shows.question}</span>
          <ArrowRight size={12} aria-hidden className="shrink-0 text-faint" />
          <span className="truncate font-semibold text-fg">{shows.answer}</span>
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

/** A question that still has no answer, on a line, with a way to answer it if there is one. */
export function AskedOpen({
  number,
  question,
  time,
  onAnswer,
}: {
  number: number;
  question: string;
  time: string;
  onAnswer?: () => void;
}) {
  return (
    <ChatEvent
      icon={CircleHelp}
      tone="text-needs-you"
      time={time}
      action={
        onAnswer && (
          <TextAction kind="quiet" onClick={onAnswer} className="text-small">
            Answer
          </TextAction>
        )
      }
    >
      <span className="shrink-0 text-needs-you">Asked</span>
      <span className="shrink-0 font-mono text-faint">Q{number}</span>
      <span className="truncate text-fg-soft">{question}</span>
    </ChatEvent>
  );
}

/** What a call opens to: what it ran, read, wrote or gave. */
function Opened({opens}: {opens: CallOpens}) {
  switch (opens.kind) {
    case 'command':
      return (
        <CommandDetail
          command={opens.command}
          output={opens.output}
          language={opens.json ? 'json' : undefined}
        />
      );
    case 'file':
      return (
        <FileDetail path={opens.path} text={opens.text} from={opens.from} />
      );
    case 'changes':
      return (
        <div className="flex flex-col gap-6">
          {opens.files.map(({path, lines}) => (
            <ChangeDetail key={path} path={path} lines={lines} />
          ))}
        </div>
      );
    case 'json':
      return <TextDetail text={opens.text} language="json" />;
    case 'plain':
      return <TextDetail text={opens.text} />;
    case 'markdown':
      return <MarkdownDetail text={opens.text} />;
  }
}

/** A call's words as its line takes them. */
const lineWords = ({
  words: {ref, ...words},
  says,
}: Pick<Extract<ActivityItem, {kind: 'tool'}>, 'words' | 'says'>) => ({
  ...words,
  reference: ref,
  says,
});

/**
 * Calls to the same tool, one after another, as one line: what they said and
 * how many worked, a spinner while one still runs. It opens to each call.
 */
function RunLine({run}: {run: ToolRun}) {
  return (
    <CallLine
      icon={CALL_ICONS[run.icon]}
      status={run.running ? 'running' : 'done'}
      {...lineWords(run)}
      time={run.at === null ? undefined : clockOf(run.at)}
      detail={
        <Folded>
          {run.calls.map(call => (
            <ActivityLineView key={call.id} line={call} />
          ))}
        </Folded>
      }
    >
      {run.count !== null && (
        <span className="shrink-0 font-mono text-caption text-faint">
          {run.count}
        </span>
      )}
    </CallLine>
  );
}

/** Several calls in a row as one line that says what they did together. */
function FoldLine({fold}: {fold: ToolFold}) {
  return (
    <CallFold
      summary={
        fold.ms === null ? fold.summary : `${fold.summary} · ${tookOf(fold.ms)}`
      }
      running={fold.running}
      doing={fold.doing}
      time={fold.at === null ? undefined : clockOf(fold.at)}
    >
      {fold.lines.map(line => (
        <ActivityLineView key={line.id} line={line} />
      ))}
    </CallFold>
  );
}

/** Questions asked in a row, as one line that opens to each. Orange while one is open. */
function AskedLine({asked}: {asked: AskedFold}) {
  const open = asked.questions.some(({shows}) => shows.answer === null);
  return (
    <ChatEvent
      icon={open ? CircleHelp : CircleCheck}
      tone={open ? 'text-needs-you' : 'text-done'}
      time={clockOf(asked.at)}
      detail={
        <Folded>
          {asked.questions.map(question => (
            <ActivityLineView key={question.id} line={question} />
          ))}
        </Folded>
      }
    >
      <span className={open ? 'text-needs-you' : 'text-fg-soft'}>
        {`Asked ${asked.questions.length} questions`}
      </span>
    </ChatEvent>
  );
}

/** One line of an activity, whatever it is, for a search to find by its id. */
export function ActivityLineView({
  line,
  onAnswer,
}: {
  line: ActivityLine;
  onAnswer?: Answer;
}) {
  return (
    <Part id={line.id}>
      {line.kind === 'fold' ? (
        <FoldLine fold={line} />
      ) : line.kind === 'run' ? (
        <RunLine run={line} />
      ) : line.kind === 'asked' ? (
        <AskedLine asked={line} />
      ) : (
        <Line item={line} onAnswer={onAnswer} />
      )}
    </Part>
  );
}

/**
 * What one event is drawn as: the one place that says it for each kind, in
 * the chat and in a task's activity alike.
 */
function Line({item, onAnswer}: {item: ActivityItem; onAnswer?: Answer}) {
  const time = clockOf(item.at);
  switch (item.kind) {
    case 'thought':
      return (
        <Thought took={item.ms === null ? undefined : tookOf(item.ms)}>
          {item.text}
        </Thought>
      );
    case 'tool':
      return (
        <CallLine
          icon={CALL_ICONS[item.icon]}
          status={item.refused ? 'refused' : item.status}
          {...lineWords(item)}
          time={
            item.status === 'running'
              ? undefined
              : clockOf(item.endedAt ?? item.at)
          }
          detail={item.opens && <Opened opens={item.opens} />}
        >
          {item.diff && <DiffCount {...item.diff} />}
        </CallLine>
      );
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
          icon={
            item.answer === 'allow'
              ? ShieldCheck
              : item.answer === 'reject'
                ? Ban
                : ShieldX
          }
          tone={item.answer === 'allow' ? 'text-done' : 'text-faint'}
          time={time}
        >
          <Verb>
            {item.answer === 'allow'
              ? 'Allowed'
              : item.answer === 'reject'
                ? 'You said no'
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
      if (item.interrupted) {
        return (
          <ChatEvent icon={CirclePause} time={time}>
            <span className="text-muted">You interrupted</span>
          </ChatEvent>
        );
      }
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
                ? CircleHelp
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

export type Answer = (
  toolCallId: string,
  decision: 'allow' | 'reject',
) => unknown;

/** What an agent did between messages. */
type Lines = Extract<FeedItem, {kind: 'activity' | 'thinking'}>;

/** The agent thinking now, for a search to find by its id. */
export function ThinkingLine({
  item,
}: {
  item: Extract<FeedItem, {kind: 'thinking'}>;
}) {
  return (
    <Part id={item.id}>
      <ThinkingNow since={item.since} thought={item.text} />
    </Part>
  );
}

/** Whether an item is lines on the rail, not a message. */
const isLines = (item: FeedItem): item is Lines =>
  item.kind === 'activity' || item.kind === 'thinking';

/** An item's lines, to join on one rail: an Activity goes around them. */
function FeedLines({item, onAnswer}: {item: Lines; onAnswer?: Answer}) {
  if (item.kind === 'thinking') return <ThinkingLine item={item} />;
  return linesOf(item.items).map(line => (
    <ActivityLineView key={line.id} line={line} onAnswer={onAnswer} />
  ));
}

export interface Speaker {
  /** Who the agent is, like `Claude Code`. */
  agent?: string;
  /** The coding agent it runs on, like `claude-code`, for its logo. */
  agentId?: string;
  /**
   * The work item whose agent speaks, by number, when the chat is a work
   * item's: its words read as another agent's, like `Claude Code on W1`.
   */
  workItem?: number;
}

/** Something said: by you, the workflow or the agent. */
export function FeedMessage(props: MessageProps) {
  return (
    <Part id={props.item.id}>
      <Said {...props} />
    </Part>
  );
}

type MessageProps = Speaker & {item: Exclude<FeedItem, Lines>};

function Said({item, agent = 'Claude Code', agentId, workItem}: MessageProps) {
  switch (item.kind) {
    case 'you': {
      // Only a fact asked about shows; the page went to the agent unseen.
      const fact = item.where === null ? null : factOf(item.where);
      return (
        <Message
          kind="you"
          author="You"
          time={clockOf(item.at)}
          where={fact === null ? undefined : <FactTag factKey={fact} />}
        >
          {item.answers ? (
            <GivenAnswers answers={item.answers} />
          ) : (
            item.text !== '' && (
              <p className="whitespace-pre-wrap">{item.text}</p>
            )
          )}
          {item.images && (
            <Pictures sources={item.images.map(sourceOf)} className="mt-6" />
          )}
        </Message>
      );
    }
    case 'board':
      return (
        <Message
          kind="board"
          author={item.from}
          about="instructions"
          markdown={item.text}
          time={clockOf(item.at)}
        >
          <Markdown text={item.text} />
          {item.images && (
            <Pictures sources={item.images.map(sourceOf)} className="mt-6" />
          )}
        </Message>
      );
    case 'agent':
      return (
        <Message
          kind={workItem === undefined ? 'agent' : 'other'}
          author={workItem === undefined ? agent : `${agent} on W${workItem}`}
          agent={agentId}
          time={item.at ? clockOf(item.at) : undefined}
          thinking={item.streaming}
          markdown={item.text}
        >
          <Markdown text={item.text} />
        </Message>
      );
  }
}

export interface ChatFeedProps extends Speaker {
  items: readonly FeedItem[];
  /** Answers a permission question the agent waits on. */
  onAnswer?: Answer;
}

/** A chat's messages and the activity between them, oldest first. */
export function ChatFeed({items, onAnswer, ...speaker}: ChatFeedProps) {
  return (
    <>
      {shownFeed(items).map(item =>
        isLines(item) ? (
          <Activity key={item.id}>
            <FeedLines item={item} onAnswer={onAnswer} />
          </Activity>
        ) : (
          <FeedMessage key={item.id} item={item} {...speaker} />
        ),
      )}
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
