import {Check, LoaderCircle, type LucideIcon, Wrench, X} from 'lucide-react';
import type {ReactNode} from 'react';
import CallChip, {type CallStatus} from '../../bits/CallChip';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {ChatEvent, Folded, useInFold} from './ChatEvent';
import {languageOf} from '../../utils/highlight';
import {useHighlight} from '../../utils/use-highlight';
import {CodeText} from '../code/CodeText';
import {CodeBlock, CodeHead} from './CodeBlock';
import {Markdown} from './Markdown';
import {useInThread} from './Thread';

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
  /** `refused` for one the person said no to, which never ran. */
  status: CallStatus | 'refused';
  /** What it does, in the agent's own words. The rest stands faint beside it. */
  says?: string;
  /** How its line begins, like `Read` or `Added label`. */
  verb?: string;
  /** What it does it to, known by a key or a number, like `TUK-12`. */
  reference?: string;
  /** What it does it to: a file, a search, a command or a name. */
  target?: string;
  /** The target is code. */
  code?: boolean;
  /** What a test case was marked as, in its colour. */
  ended?: 'passed' | 'failed';
  /** Faint after it, like `in src`. */
  about?: string;
  /** More of it, like the lines it changed. */
  children?: ReactNode;
  time?: string;
  /** What it opens to, like a CallDetail. */
  detail?: ReactNode;
}

/** One tool call: what it does, how it went, opening to what it ran and gave. */
export function CallLine({
  icon,
  status,
  says,
  verb,
  reference,
  target,
  code = false,
  ended,
  about,
  children,
  time,
  detail,
}: CallLineProps) {
  const inFold = useInFold();
  // While it runs, its spinner stands on a thread's line, as in a fold.
  const spins = useInThread() && status === 'running';
  const refused = status === 'refused';
  const glyph = refused ? null : GLYPH[status];
  const failed = status === 'failed';
  const marked = glyph !== null && (inFold || spins);
  const begins = cn('shrink-0', failed ? 'text-failed' : 'text-muted');
  return (
    <ChatEvent
      icon={marked ? glyph.icon : icon}
      label={marked ? status : undefined}
      tone={marked ? glyph.tone : failed ? 'text-failed' : undefined}
      time={inFold ? undefined : time}
      detail={detail}
    >
      {refused && <span className={begins}>You said no</span>}
      {says ? (
        <>
          <span
            className={cn(
              // Beside a command, it keeps its room and the command is cut.
              target ? 'max-w-[70%] shrink-0 truncate' : 'truncate',
              failed ? 'text-failed' : 'text-fg',
            )}
          >
            {says}
          </span>
          {target && (
            <span className="truncate font-mono text-faint">{target}</span>
          )}
        </>
      ) : (
        <>
          {verb && <span className={begins}>{verb}</span>}
          {reference && (
            <span className="shrink-0 font-mono text-faint">{reference}</span>
          )}
          {target && (
            <span
              className={cn(
                'truncate',
                code && 'font-mono',
                ended === undefined
                  ? 'text-fg'
                  : ended === 'passed'
                    ? 'text-done'
                    : 'text-failed',
              )}
            >
              {target}
            </span>
          )}
          {about && (
            <span className="max-w-[40%] shrink-0 truncate text-faint">
              {about}
            </span>
          )}
        </>
      )}
      {children}
      {!marked && glyph && (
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
  /** Each of them: CallLines, and what was thought between them. */
  children: ReactNode;
}

/**
 * Several tool calls in a row as one line, opening to each of them: a chip in
 * a chat, plain words on a thread's line.
 */
export function CallFold({
  summary,
  running,
  doing,
  time,
  children,
}: CallFoldProps) {
  if (useInThread()) {
    const {icon, tone} = GLYPH[running ? 'running' : 'done'];
    return (
      <ChatEvent
        icon={running ? icon : Wrench}
        label={running ? 'running' : undefined}
        tone={running ? tone : undefined}
        time={time}
        detail={<Folded>{children}</Folded>}
      >
        <span className="shrink-0 text-muted">{summary}</span>
        {running && doing && (
          <span className="truncate text-faint">· {doing}</span>
        )}
        {!running && (
          <Icon icon={icon} label="done" size={12} className={tone} />
        )}
      </ChatEvent>
    );
  }
  return (
    <ChatEvent icon={Wrench} time={time} detail={<Folded>{children}</Folded>}>
      <CallChip verb={summary} status={running ? 'running' : 'done'}>
        {running && doing && (
          <span className="truncate text-faint">· {doing}</span>
        )}
      </CallChip>
    </ChatEvent>
  );
}

/** Its lines scroll once it is this tall, its head staying in place. */
const SCROLLS = 'my-0 [&>pre]:max-h-320 [&>pre]:overflow-auto';

export interface CommandDetailProps {
  /** The whole command. */
  command: string;
  /** What it printed. */
  output: string;
  /** The output's language, like `json`; plain without. */
  language?: string;
}

/** A command and, under a line in the same box, what it printed, each to copy on its own. */
export function CommandDetail({command, output, language}: CommandDetailProps) {
  return (
    <div className="flex flex-col divide-y divide-line">
      <CodeBlock
        language="bash"
        label="command"
        code={command}
        wrap
        className={SCROLLS}
      />
      {output !== '' && (
        <CodeBlock
          language={language}
          label="output"
          code={output}
          className={SCROLLS}
        />
      )}
    </div>
  );
}

export interface FileDetailProps {
  path: string;
  text: string;
  /** The number of its first line. */
  from: number;
}

/** Lines of a file as a call read them, numbered as they are in it. */
export function FileDetail({path, text, from}: FileDetailProps) {
  return (
    <CodeBlock
      language={languageOf(path) ?? undefined}
      label=""
      path={path}
      code={text}
      from={from}
      className={SCROLLS}
    />
  );
}

export interface TextDetailProps {
  text: string;
  /** Its language, like `json`, which its head says too; plain without. */
  language?: string;
}

/** Text a call gave, as it came. */
export function TextDetail({text, language}: TextDetailProps) {
  return <CodeBlock language={language} code={text} className={SCROLLS} />;
}

/** What a call gave or the agent wrote with it, as Markdown. */
export function MarkdownDetail({text}: {text: string}) {
  return (
    <div className="max-h-320 overflow-y-auto text-body break-words text-fg-soft">
      <Markdown text={text} />
    </div>
  );
}

/** A line of a change; `null` where lines are left out. */
export type ChangedLine = {
  kind: 'add' | 'remove' | 'context';
  text: string;
} | null;

export interface ChangeDetailProps {
  path: string;
  lines: readonly ChangedLine[];
}

const SIGN = {add: '+', remove: '−', context: ''} as const;

/** The lines a call changed in a file, in its colours. Its button copies the new ones. */
export function ChangeDetail({path, lines}: ChangeDetailProps) {
  const language = languageOf(path);
  // Each side is read on its own: together they are no code.
  const sideOf = (gone: 'add' | 'remove') =>
    lines
      .filter(line => line?.kind !== gone)
      .map(line => line?.text ?? '')
      .join('\n');
  const [before, after] = [sideOf('add'), sideOf('remove')];
  const old = useHighlight(before, language);
  const now = useHighlight(after, language);
  let oldAt = 0;
  let nowAt = 0;
  return (
    <figure className={cn('bg-code select-text', SCROLLS)}>
      <CodeHead path={path} copies={after} />
      <pre className="code-text py-8 text-fg">
        <code className="block w-max min-w-full">
          {lines.map((line, at) => {
            const parts = line?.kind === 'remove' ? old?.[oldAt] : now?.[nowAt];
            if (line?.kind !== 'add') oldAt += 1;
            if (line?.kind !== 'remove') nowAt += 1;
            if (line === null) {
              return (
                <span key={at} className="block px-10 text-faint select-none">
                  ⋯
                </span>
              );
            }
            const {kind, text} = line;
            return (
              <span
                key={at}
                data-kind={kind}
                className={cn(
                  'flex px-10',
                  kind === 'add' && 'bg-done/8',
                  kind === 'remove' && 'bg-failed/8',
                )}
              >
                <span
                  aria-hidden
                  className={cn(
                    'w-20 shrink-0 select-none',
                    kind === 'add' ? 'text-done' : 'text-failed',
                  )}
                >
                  {SIGN[kind]}
                </span>
                <span>
                  {text === '' ? ' ' : <CodeText text={text} parts={parts} />}
                </span>
              </span>
            );
          })}
        </code>
      </pre>
    </figure>
  );
}
