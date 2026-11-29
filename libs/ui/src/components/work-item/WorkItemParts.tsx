import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {ChevronRight, FilePen, Flag} from 'lucide-react';
import type {ReactNode} from 'react';
import ShinyText from '../../bits/ShinyText';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';

/** A work item's properties, sticky beside its page, with no divider. */
export function Properties({children}: {children: ReactNode}) {
  return (
    <aside
      aria-label="Properties"
      className="sticky top-0 flex w-320 shrink-0 flex-col gap-24 self-start px-20 py-24"
    >
      {children}
    </aside>
  );
}

/** One property: its name faint above, then what it is. */
export function Property({
  label,
  children,
}: {
  label: string;
  children: ReactNode;
}) {
  return (
    <section aria-label={label} className="flex flex-col gap-8">
      <h3 className="text-caption text-faint">{label}</h3>
      {children}
    </section>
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
      <div className="text-body text-fg">{children}</div>
    </section>
  );
}

export interface DiffLine {
  kind: 'add' | 'remove' | 'context';
  text: string;
}

export interface DiffHunk {
  /** Its `@@` line. */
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

/** A work item's changes so far: each file with its counts, opening to its diff. */
export function Changes({files, live, open = []}: ChangesProps) {
  const added = files.reduce((sum, f) => sum + f.added, 0);
  const removed = files.reduce((sum, f) => sum + f.removed, 0);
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
          // The muted and fg tokens: Shiny Text can't read CSS variables.
          <ShinyText
            color="#8a8b91"
            shineColor="#e6e6e8"
            className="text-caption"
          >
            updating as {live} works
          </ShinyText>
        )}
      </div>
      {files.map(file => (
        <Collapsible key={file.path} defaultOpen={open.includes(file.path)}>
          <CollapsibleTrigger className="group flex h-26 w-full cursor-default items-center gap-8 text-left outline-none focus-visible:outline-1 focus-visible:outline-accent">
            <Icon
              icon={ChevronRight}
              size={12}
              className="text-faint transition-transform group-data-open:rotate-90"
            />
            <Icon icon={FilePen} className="text-muted" />
            <span className="flex-1 truncate font-mono text-small text-fg-soft">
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
            <div className="overflow-x-auto bg-sheet py-8 font-mono text-small">
              {(file.hunks ?? []).map(hunk => (
                <div key={hunk.header}>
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
                      <span aria-hidden className={SIGN_LOOK[line.kind]}>
                        {SIGN[line.kind]}
                      </span>
                      {line.text}
                    </p>
                  ))}
                </div>
              ))}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      ))}
    </section>
  );
}
