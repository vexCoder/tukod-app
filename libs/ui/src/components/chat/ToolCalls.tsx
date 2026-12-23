import {Check, LoaderCircle, type LucideIcon, Wrench, X} from 'lucide-react';
import type {ReactNode} from 'react';
import CallChip, {type CallStatus} from '../../bits/CallChip';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {ChatEvent, Folded, useInFold} from './ChatEvent';
import {CodeBlock} from './CodeBlock';
import {Markdown} from './Markdown';

const GLYPH: Record<CallStatus, {icon: LucideIcon; tone: string}> = {
  running: {
    icon: LoaderCircle,
    tone: 'text-working motion-safe:animate-spin',
  },
  done: {icon: Check, tone: 'text-done'},
  failed: {icon: X, tone: 'text-failed'},
};

export interface CallLineProps {
  /** The kind of tool, on the rail; in a fold, how it went stands there. */
  icon: LucideIcon;
  status: CallStatus;
  /** What it does, in words. Without them, `verb` and `target` say it. */
  says?: string;
  /** What it does, like `Read` or `Ran`. */
  verb?: string;
  /** What it does it to: a path, a search or a command; faint beside words. */
  target?: string;
  /** More of it, like the lines it changed. */
  children?: ReactNode;
  time?: string;
  /** What it opens to, like a CallDetail. */
  detail?: ReactNode;
  /** See ChatEvent's. */
  held?: boolean;
}

/** One tool call: what it does, how it went, opening to what it ran and gave. */
export function CallLine({
  icon,
  status,
  says,
  verb,
  target,
  children,
  time,
  detail,
  held,
}: CallLineProps) {
  const inFold = useInFold();
  const glyph = GLYPH[status];
  const failed = status === 'failed';
  return (
    <ChatEvent
      icon={inFold ? glyph.icon : icon}
      label={inFold ? status : undefined}
      tone={inFold ? glyph.tone : failed ? 'text-failed' : undefined}
      time={inFold ? undefined : time}
      detail={detail}
      held={held}
    >
      {says ? (
        <span
          className={cn(
            // Beside a command, it keeps its room and the command is cut.
            target ? 'max-w-[70%] shrink-0 truncate' : 'truncate',
            failed ? 'text-failed' : 'text-fg-soft',
          )}
        >
          {says}
        </span>
      ) : (
        verb && (
          <span
            className={cn('shrink-0', failed ? 'text-failed' : 'text-muted')}
          >
            {verb}
          </span>
        )
      )}
      {target && (
        <span
          className={cn(
            'truncate font-mono',
            says ? 'text-faint' : 'text-fg-soft',
          )}
        >
          {target}
        </span>
      )}
      {children}
      {!inFold && (
        <Icon
          icon={glyph.icon}
          label={status}
          size={12}
          className={cn('shrink-0', glyph.tone)}
        />
      )}
    </ChatEvent>
  );
}

export interface CallFoldProps {
  /** What they did, or are doing, like `Ran 10 commands · 41s`. */
  summary: string;
  running: boolean;
  /** What the newest one does, while they run. */
  doing?: string;
  time?: string;
  /** See ChatEvent's. */
  held?: boolean;
  /** Each of them: CallLines, and what was thought between them. */
  children: ReactNode;
}

/** Several tool calls in a row as one line, opening to each of them. */
export function CallFold({
  summary,
  running,
  doing,
  time,
  held,
  children,
}: CallFoldProps) {
  return (
    <ChatEvent
      icon={Wrench}
      time={time}
      held={held}
      detail={<Folded>{children}</Folded>}
    >
      <CallChip verb={summary} status={running ? 'running' : 'done'}>
        {running && doing && (
          <span className="truncate text-faint">· {doing}</span>
        )}
      </CallChip>
    </ChatEvent>
  );
}

export interface CallDetailProps {
  /** The whole command, for a call that ran one. */
  command?: string;
  /** What it gave: a command's as it was printed, any other's as Markdown. */
  output: string;
}

/** Its lines scroll once it is this tall, its head staying in place. */
const SCROLLS = 'my-0 [&>pre]:max-h-320 [&>pre]:overflow-auto';

/** What a tool call ran and what it gave, each to copy on its own. */
export function CallDetail({command, output}: CallDetailProps) {
  if (command === undefined) {
    return (
      <div className="max-h-320 overflow-y-auto text-body break-words text-fg-soft">
        <Markdown text={output} />
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <CodeBlock language="command" code={command} className={SCROLLS} />
      {output !== '' && (
        <CodeBlock language="output" code={output} className={SCROLLS} />
      )}
    </div>
  );
}
