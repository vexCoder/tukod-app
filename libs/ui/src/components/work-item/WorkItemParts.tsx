import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {ChevronRight, FilePen, Flag, LoaderCircle} from 'lucide-react';
import {motion} from 'motion/react';
import {type ReactNode, useEffect, useRef, useState} from 'react';
import ShinyText from '../../bits/ShinyText';
import {cn} from '../../utils/cn';
import {EASE_OUT} from '../../utils/motion';
import {useRoleColor} from '../../utils/theme';
import {Icon} from '../base/Icon';
import {AgentLogo} from '../marks/AgentLogo';
import {Count} from '../marks/Count';

/** A work item's properties, one under another; SplitLayout places them beside the page. */
export function Properties({children}: {children: ReactNode}) {
  return (
    <aside aria-label="Properties" className="flex flex-col gap-24">
      {children}
    </aside>
  );
}

/** One property: its name faint above, then what it is. */
export function Property({
  label,
  count,
  children,
}: {
  label: string;
  /** How much of it there is, after its name, like `1 of 3 done`. */
  count?: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="flex flex-col gap-8">
      <h3 className="flex items-center gap-6 text-caption text-faint">
        {label}
        {count && <span>{count}</span>}
      </h3>
      {children}
    </section>
  );
}

export interface ItemAgentProps {
  /** The named agent, like `Reviewer`. */
  name: string;
  /** The coding agent it runs on, like `claude-code`. */
  agent?: string;
  /** It runs now: a turning amber loader instead of its logo. */
  running: boolean;
  /** What it does, or why it stopped, under it, like `stopped by you`. */
  line: string;
  /** failed: in red. needs-you: it waits on you, in orange. Faint without one. */
  tone?: 'failed' | 'needs-you' | 'quiet';
  /** At the end of its row: an AgentSwitch, to stop or continue it. */
  action?: ReactNode;
}

const AGENT_LINE = {
  failed: 'text-failed/80',
  'needs-you': 'text-needs-you/80',
  quiet: 'text-faint',
} as const;

/**
 * One named agent that works on a task, in its Agents property: its coding
 * agent's logo, or an amber loader while it runs, its name, what it does
 * under it, and what stops or continues it at the end.
 */
export function ItemAgent({
  name,
  agent,
  running,
  line,
  tone = 'quiet',
  action,
}: ItemAgentProps) {
  return (
    <li aria-label={name} className="flex items-start gap-8">
      <span className="flex min-w-0 flex-1 flex-col gap-2">
        <span className="flex items-center gap-8 text-body text-fg">
          {running ? (
            <Icon
              icon={LoaderCircle}
              label="running"
              className="animate-spin text-working"
            />
          ) : (
            <AgentLogo agent={agent} />
          )}
          {name}
        </span>
        <span
          className={cn(
            'pl-22 text-small wrap-anywhere tabular-nums',
            AGENT_LINE[tone],
          )}
        >
          {line}
        </span>
      </span>
      {action}
    </li>
  );
}

export interface OutcomeProps {
  /** Whose outcome, like `Claude Code`. */
  by: string;
  children: ReactNode;
}

/** What the agent said it did, when it finished: a green line down its side. */
export function Outcome({by, children}: OutcomeProps) {
  return (
    <section
      aria-label={`Outcome, from ${by}`}
      className="flex flex-col gap-6 border-l border-done py-2 pl-12 transition duration-180 starting:opacity-0 motion-safe:starting:translate-y-2"
    >
      <p className="flex items-center gap-6 text-caption text-muted">
        <Icon icon={Flag} size={12} />
        Outcome, from {by}
      </p>
      <div className="text-body text-fg select-text">{children}</div>
    </section>
  );
}

export interface DiffLine {
  kind: 'add' | 'remove' | 'context';
  text: string;
}

export interface DiffHunk {
  /** Its `@@` line. When it says where it is, like `@@ -84,7 +84,9 @@`, its lines are numbered from there. */
  header: string;
  lines: readonly DiffLine[];
}

export interface ChangedFile {
  path: string;
  added: number;
  removed: number;
  hunks?: readonly DiffHunk[];
}

export interface ChangesProps {
  files: readonly ChangedFile[];
  /** Whose work it follows while it works, like `Claude Code`: it says so, shimmering. */
  live?: string;
  /** The files shown open at first, by path. */
  open?: readonly string[];
}

const SIGN = {add: '+', remove: '-', context: ' '} as const;
const LINE_LOOK = {
  add: 'bg-done/8 text-fg',
  remove: 'bg-failed/8 text-fg',
  context: 'text-muted',
} as const;
const SIGN_LOOK = {
  add: 'text-done',
  remove: 'text-failed',
  context: 'text-faint',
} as const;

/** Where a unified diff's `@@` line says its hunk starts, in the old file and the new. */
const START = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/;

/**
 * Each line's number: a removed line's in the old file, any other's in the
 * new. None when the hunk's head doesn't say where it starts.
 */
function lineNumbers(hunk: DiffHunk): Array<number | null> {
  const start = START.exec(hunk.header);
  if (!start) return hunk.lines.map(() => null);
  let old = Number(start[1]);
  let now = Number(start[2]);
  return hunk.lines.map(line => {
    if (line.kind === 'remove') return old++;
    if (line.kind === 'context') old += 1;
    return now++;
  });
}

/** A hunk is known by its file and its place in it. */
const hunkId = (file: ChangedFile, at: number) => `${file.path}#${at}`;

/**
 * How many times each hunk has lit up: once each time it changes, but not
 * on first show.
 */
function useLit(
  files: readonly ChangedFile[],
): Readonly<Record<string, number>> {
  const [lit, setLit] = useState<Record<string, number>>({});
  const last = useRef<ReadonlyMap<string, string> | null>(null);
  useEffect(() => {
    const now = new Map(
      files.flatMap(file =>
        (file.hunks ?? []).map(
          (hunk, at) => [hunkId(file, at), JSON.stringify(hunk)] as const,
        ),
      ),
    );
    const before = last.current;
    last.current = now;
    if (before === null) return;
    const changed = [...now].filter(([id, was]) => before.get(id) !== was);
    if (changed.length === 0) return;
    setLit(times => {
      const next = {...times};
      for (const [id] of changed) next[id] = (next[id] ?? 0) + 1;
      return next;
    });
  }, [files]);
  return lit;
}

/** How long a changed hunk takes to fade back, in seconds: about a second. */
const LIT_FADE = 1;

/**
 * A work item's changes so far: each file with its counts, opening to its
 * numbered diff. A hunk that just changed lights green, or red when it only
 * removes, and fades back, so you see what the agent just touched.
 */
export function Changes({files, live, open = []}: ChangesProps) {
  const muted = useRoleColor('muted');
  const fg = useRoleColor('fg');
  const added = files.reduce((sum, f) => sum + f.added, 0);
  const removed = files.reduce((sum, f) => sum + f.removed, 0);
  const lit = useLit(files);
  return (
    <section aria-label="Changes" className="flex flex-col gap-10">
      <div className="flex items-center gap-8">
        <h3 className="text-body font-semibold text-fg-soft">Changes</h3>
        <span className="text-small text-faint">
          {files.length} {files.length === 1 ? 'file' : 'files'} · +
          <Count value={added} /> −<Count value={removed} />
        </span>
        <span className="flex-1" />
        {live && (
          // The muted and fg roles: Shiny Text can't read CSS variables.
          <ShinyText color={muted} shineColor={fg} className="text-caption">
            updating as {live} works
          </ShinyText>
        )}
      </div>
      {files.map(file => (
        <Collapsible key={file.path} defaultOpen={open.includes(file.path)}>
          <CollapsibleTrigger className="group flex h-26 w-full cursor-default items-center gap-8 text-left outline-none focus-visible:outline-1 focus-visible:outline-accent-ink">
            <Icon
              icon={ChevronRight}
              size={12}
              className="text-faint transition-transform group-data-open:rotate-90"
            />
            <Icon icon={FilePen} className="text-muted" />
            <span className="flex-1 truncate font-mono text-small text-fg-soft select-text">
              {file.path}
            </span>
            <span className="font-mono text-caption text-done">
              +{file.added}
            </span>
            <span className="font-mono text-caption text-failed">
              −{file.removed}
            </span>
          </CollapsibleTrigger>
          <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
            <div className="overflow-x-auto bg-sheet py-8 font-mono text-small select-text">
              {(file.hunks ?? []).map((hunk, place) => {
                const id = hunkId(file, place);
                const numbers = lineNumbers(hunk);
                const adds = hunk.lines.some(line => line.kind === 'add');
                return (
                  <div key={id} className="relative">
                    {lit[id] !== undefined && (
                      // Lit as it changes, fading back.
                      <motion.span
                        key={lit[id]}
                        aria-hidden
                        data-lit
                        initial={{opacity: 1}}
                        animate={{opacity: 0}}
                        transition={{duration: LIT_FADE, ease: EASE_OUT}}
                        className={cn(
                          'pointer-events-none absolute inset-0',
                          adds ? 'bg-done/20' : 'bg-failed/20',
                        )}
                      />
                    )}
                    <p className="px-12 text-faint">{hunk.header}</p>
                    {hunk.lines.map((line, at) => (
                      <p
                        key={`${at}:${line.text}`}
                        data-kind={line.kind}
                        className={cn(
                          'flex gap-10 px-12 py-1 whitespace-pre',
                          LINE_LOOK[line.kind],
                        )}
                      >
                        {numbers[at] !== null && (
                          <span
                            aria-hidden
                            data-line-number
                            className="w-28 shrink-0 text-right text-caption text-faint tabular-nums select-none"
                          >
                            {numbers[at]}
                          </span>
                        )}
                        <span
                          aria-hidden
                          className={cn('select-none', SIGN_LOOK[line.kind])}
                        >
                          {SIGN[line.kind]}
                        </span>
                        {line.text}
                      </p>
                    ))}
                  </div>
                );
              })}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      ))}
    </section>
  );
}
