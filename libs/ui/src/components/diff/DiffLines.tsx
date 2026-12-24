// A file's lines in the diff: its hunks, with the ways to show more of the
// file around them, and the comments under its lines.
import {Button} from '@ui-sdk/react/button';
import {ChevronDown, ChevronsUpDown, ChevronUp, Plus} from 'lucide-react';
import {motion} from 'motion/react';
import {
  Fragment,
  memo,
  type PointerEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {cn} from '../../utils/cn';
import type {CodeLine} from '../../utils/highlight';
import {EASE_OUT} from '../../utils/motion';
import {Icon} from '../base/Icon';
import {type CodeSpan, CodeText} from '../code/CodeText';
import type {ColumnColor} from '../marks/ColumnMark';
import {changedWords} from './changed-words';
import {NoteEditor, SavedNote} from './DiffNote';
import {
  anchorOf,
  type DiffFileData,
  type DiffHunkData,
  type DiffLineData,
  type DiffNoteData,
  linesLabel,
  type NotedLines,
  notedLines,
} from './types';
import type {Noting} from './use-noting';

const SIGN = {add: '+', remove: '−', context: ' '} as const;
const LINE_LOOK = {
  add: 'bg-done/8',
  remove: 'bg-failed/8',
  context: '',
} as const;
const SIGN_LOOK = {
  add: 'text-done',
  remove: 'text-failed',
  context: 'text-faint',
} as const;

// Each colour as CSS can mix it.
const HUE: Record<ColumnColor, string> = {
  gray: 'var(--color-hue-gray)',
  red: 'var(--color-hue-red)',
  orange: 'var(--color-hue-orange)',
  amber: 'var(--color-hue-amber)',
  green: 'var(--color-hue-green)',
  teal: 'var(--color-hue-teal)',
  blue: 'var(--color-hue-blue)',
  indigo: 'var(--color-hue-indigo)',
  purple: 'var(--color-hue-purple)',
  pink: 'var(--color-hue-pink)',
};

/** How much of its work items' colour a changed line takes. */
const TINT = '18%';

/** The colours side by side in equal parts, left to right, as a CSS image. */
function stripes(colors: readonly string[]): string {
  const part = 100 / colors.length;
  const stops = colors.map(
    (color, at) => `${color} ${at * part}% ${(at + 1) * part}%`,
  );
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

/** How a file's lines show whose they are. */
export interface DiffTint {
  /** A work item's colour, by its number. */
  colorOf: (number: number) => ColumnColor;
  /** Only this work item's lines keep their colour; other changes fade. */
  only?: number | null;
}

/** The runs of changed lines in a hunk, each as one text. */
function runsOf(hunk: DiffHunkData): string[] {
  const runs: string[] = [];
  let run = '';
  for (const {kind, text} of hunk.lines) {
    if (kind !== 'context') run += `${kind}${text}\n`;
    else if (run !== '') {
      runs.push(run);
      run = '';
    }
  }
  return run === '' ? runs : [...runs, run];
}

/**
 * The hunks that just changed: those with changed lines that weren't there
 * before, but none on first show. Lines nothing changed don't count, as the
 * person shows more of them. `ended` is for once they have flashed.
 */
function useFlashes(hunks: readonly DiffHunkData[]) {
  const [flash, setFlash] = useState<{
    turn: number;
    runs: ReadonlySet<string>;
  }>({turn: 0, runs: new Set()});
  const last = useRef<ReadonlySet<string> | null>(null);
  useEffect(() => {
    const now = new Set(hunks.flatMap(runsOf));
    const before = last.current;
    last.current = now;
    if (before === null) return;
    const changed = new Set([...now].filter(run => !before.has(run)));
    if (changed.size === 0) return;
    setFlash(old => ({turn: old.turn + 1, runs: changed}));
  }, [hunks]);
  return {
    turn: flash.turn,
    changed: (hunk: DiffHunkData) =>
      flash.runs.size > 0 && runsOf(hunk).some(run => flash.runs.has(run)),
    ended: () => setFlash(old => ({...old, runs: new Set()})),
  };
}

/** How long a changed hunk takes to fade back, in seconds. */
const FLASH_FADE = 2;

export interface DiffLinesProps {
  file: DiffFileData;
  /** All its lines, in order, as `noting` has them. */
  lines: readonly DiffLineData[];
  tint?: DiffTint;
  /** The coloured parts of the file's lines on each side, in order. */
  colors: {
    before: readonly CodeLine[] | null;
    after: readonly CodeLine[] | null;
  };
  onShowMore?: (at: number) => void;
  notes: readonly DiffNoteData[];
  noting: Noting;
  /** Gives why it couldn't be kept, as `onEditNote` does. */
  onAddNote?: (at: NotedLines, text: string) => Promise<string | null>;
  onEditNote?: (id: string, text: string) => Promise<string | null>;
  onRemoveNote?: (id: string) => void;
}

/** A file's hunks, with its comments under their lines, and those whose lines are gone at the end. */
export function DiffLines({
  file,
  lines,
  tint,
  colors,
  onShowMore,
  notes,
  noting,
  onAddNote,
  onEditNote,
  onRemoveNote,
}: DiffLinesProps) {
  const flash = useFlashes(file.hunks);
  const changed = useMemo(() => changedWords(lines), [lines]);
  const {adding, lit} = noting;
  const under = new Map<number | null, DiffNoteData[]>();
  for (const note of notes) {
    const place = noting.placeOf(note);
    under.set(place, [...(under.get(place) ?? []), note]);
  }
  const rowOf = (note: DiffNoteData, gone = false) => {
    const about = gone
      ? `${linesLabel(note)}, no longer in the diff`
      : linesLabel(note);
    return noting.editing === note.id ? (
      <NoteEditor
        key={note.id}
        about={about}
        initial={note.text}
        onCancel={noting.close}
        onSave={text => saved(onEditNote?.(note.id, text), noting)}
      />
    ) : (
      <SavedNote
        key={note.id}
        name={note.name}
        about={about}
        text={note.text}
        state={note.state}
        outcome={note.outcome}
        onPoint={pointed => noting.point(pointed ? note.id : null)}
        onEdit={onEditNote && (() => noting.edit(note.id))}
        onRemove={onRemoveNote && (() => onRemoveNote(note.id))}
      />
    );
  };
  const orphans = under.get(null) ?? [];

  const starts: number[] = [];
  let count = 0;
  for (const hunk of file.hunks) {
    starts.push(count);
    count += hunk.lines.length;
  }
  const hunks = file.hunks.map((hunk, at) => (
    <div key={at} data-hunk className="relative">
      {flash.changed(hunk) && (
        // It just changed: it flashes, and fades back.
        <motion.span
          key={flash.turn}
          aria-hidden
          data-flashed
          initial={{opacity: 1}}
          animate={{opacity: 0}}
          transition={{duration: FLASH_FADE, ease: EASE_OUT}}
          onAnimationComplete={flash.ended}
          className="pointer-events-none absolute inset-0 bg-accent/10"
        />
      )}
      <p className="flex h-30 items-center gap-10 bg-hunk px-16 font-mono text-small text-faint">
        {onShowMore && (hunk.hidden ?? 0) > 0 && (
          <ShowMore
            way={at === 0 ? 'up' : 'both'}
            onClick={() => onShowMore(at)}
          />
        )}
        <span className="min-w-0 truncate whitespace-pre select-text">
          {hunk.header}
        </span>
      </p>
      <Scroller>
        {width =>
          hunk.lines.map((line, i) => {
            const place = starts[at]! + i;
            const here = under.get(place) ?? [];
            const writes = adding?.to === place;
            return (
              <Fragment key={i}>
                <Line
                  line={line}
                  place={place}
                  tint={tint}
                  parts={
                    line.kind === 'remove'
                      ? colors.before?.[line.oldNumber! - 1]
                      : colors.after?.[line.newNumber! - 1]
                  }
                  changed={changed.get(place)}
                  lit={lit !== null && lit.from <= place && place <= lit.to}
                  onPress={onAddNote && noting.press}
                  onPick={onAddNote && noting.pick}
                />
                {line.noNewline && (
                  <p
                    data-no-newline
                    className="flex gap-10 px-16 py-1 font-mono text-caption text-faint select-none"
                  >
                    <span className="w-26 shrink-0" />
                    No newline at end of file
                  </p>
                )}
                {(here.length > 0 || writes) && (
                  <div
                    // It stays in view while the lines scroll sideways.
                    style={{width: width || undefined}}
                    className={cn('sticky left-0', NOTES)}
                  >
                    {here.map(note => rowOf(note))}
                    {writes && (
                      <Adding
                        about={notedLines(
                          lines.slice(adding.from, adding.to + 1),
                        )}
                        noting={noting}
                        onAddNote={onAddNote}
                      />
                    )}
                  </div>
                )}
              </Fragment>
            );
          })
        }
      </Scroller>
    </div>
  ));
  return (
    <div ref={noting.box}>
      {hunks}
      {onShowMore && (file.hiddenBelow ?? 0) > 0 && (
        <p className="flex h-26 items-center bg-hunk px-16">
          <ShowMore way="down" onClick={() => onShowMore(file.hunks.length)} />
        </p>
      )}
      {orphans.length > 0 && (
        <div className={NOTES}>{orphans.map(note => rowOf(note, true))}</div>
      )}
    </div>
  );
}

/** Notes one under another share the line between them. */
const NOTES = 'flex flex-col *:not-first:-mt-px';

/** Closes what is being written once it is saved, and gives why it wasn't. */
async function saved(
  saving: Promise<string | null> | undefined,
  noting: Noting,
): Promise<string | null> {
  const why = (await saving) ?? null;
  if (why === null) noting.close();
  return why;
}

/** The comment being written about the lines picked. */
function Adding({
  about,
  noting,
  onAddNote,
}: {
  about: NotedLines;
  noting: Noting;
  onAddNote: DiffLinesProps['onAddNote'];
}) {
  return (
    <NoteEditor
      about={linesLabel(about)}
      // Picking other lines moves it, with what is written so far.
      initial={noting.draft}
      onChange={noting.setDraft}
      onCancel={noting.close}
      onSave={text => saved(onAddNote?.(about, text), noting)}
    />
  );
}

const WAYS = {
  up: {icon: ChevronUp, label: 'Show more lines above'},
  both: {icon: ChevronsUpDown, label: 'Show more lines between'},
  down: {icon: ChevronDown, label: 'Show more lines below'},
} as const;

/** Shows more of the lines the diff leaves out, the way its arrow points. */
function ShowMore({
  way,
  onClick,
}: {
  way: keyof typeof WAYS;
  onClick: () => void;
}) {
  const {icon, label} = WAYS[way];
  return (
    <Button
      aria-label={label}
      title={label}
      onClick={onClick}
      className="flex h-18 w-22 shrink-0 cursor-default items-center justify-center bg-control text-muted outline-none transition-colors duration-120 hover:bg-hover hover:text-fg focus-visible:outline-1 focus-visible:outline-offset-1 focus-visible:outline-accent-ink"
    >
      <Icon icon={icon} size={12} />
    </Button>
  );
}

/**
 * A hunk's lines, which scroll sideways on their own when one is too long
 * for the pane. It tells what's inside how wide it shows, so a note under a
 * line stays in view as the lines scroll.
 */
function Scroller({children}: {children: (width: number) => ReactNode}) {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const element = ref.current;
    if (!element) return;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    setWidth(element.clientWidth);
    return () => observer.disconnect();
  }, []);
  return (
    <div ref={ref} className="overflow-x-auto">
      <div className="w-max min-w-full">{children(width)}</div>
    </div>
  );
}

/** How a line shows whose it is: its work items' colours, or faded, or neither. */
function lookOf(line: DiffLineData, tint: DiffTint | undefined) {
  const owners = line.owners ?? [];
  if (!tint || line.kind === 'context') return null;
  const {only = null} = tint;
  if (only !== null && !owners.includes(only))
    return {faded: true, hue: null} as const;
  if (owners.length === 0) return null;
  const hues = owners.map(owner => HUE[tint.colorOf(owner)]);
  return {
    faded: false,
    hue: hues[0]!,
    label: owners.map(owner => `W${owner}`).join(', '),
    bar: stripes(hues),
    fill: stripes(
      hues.map(hue => `color-mix(in srgb, ${hue} ${TINT}, transparent)`),
    ),
  } as const;
}

/** The colour a changed line's changed words are brightened with. */
function markOf(line: DiffLineData, look: ReturnType<typeof lookOf>): string {
  if (look?.hue) return look.hue;
  return line.kind === 'add' ? 'var(--color-done)' : 'var(--color-failed)';
}

/** One line, with its sign, number and colours, and the + that takes a note on it. */
function LineRow({
  line,
  place,
  tint,
  parts,
  changed,
  lit,
  onPress,
  onPick,
}: {
  line: DiffLineData;
  place: number;
  tint?: DiffTint;
  parts?: CodeLine;
  /** The words in it that changed. */
  changed?: CodeSpan;
  /** It is one of the lines a note is about. */
  lit: boolean;
  onPress?: Noting['press'];
  onPick?: Noting['pick'];
}) {
  const at = anchorOf(line);
  const look = lookOf(line, tint);
  const number = line.kind === 'remove' ? line.oldNumber : line.newNumber;
  const press =
    onPress && at ? {onPointerDown: (e: PointerEvent) => onPress(e, at)} : {};
  return (
    <div
      data-kind={line.kind}
      data-place={place}
      data-lit={lit ? '' : undefined}
      data-owners={line.owners?.join(' ') || undefined}
      data-faded={look?.faded ? '' : undefined}
      title={look?.label}
      style={look?.fill ? {backgroundImage: look.fill} : undefined}
      className={cn(
        'diff-text group/line relative flex gap-10 px-16 whitespace-pre text-fg select-text transition-[background-color,opacity] duration-120 hover:bg-hover',
        look === null && LINE_LOOK[line.kind],
        look?.faded && 'opacity-40',
      )}
    >
      {look?.bar && (
        <span
          aria-hidden
          data-tint
          style={{backgroundImage: look.bar}}
          className="absolute inset-y-0 left-0 w-6"
        />
      )}
      {lit && (
        <span
          aria-hidden
          data-lit-bar
          className="pointer-events-none absolute inset-y-0 right-0 left-6 border-l-2 border-accent-ink bg-accent-ink/9"
        />
      )}
      {onPick && at && (
        <Button
          aria-label={`Comment on line ${at.line}`}
          title="Comment. Drag for more lines"
          {...press}
          // The mouse has pressed it already; this is the keyboard.
          onClick={event => {
            if (event.detail === 0) onPick(at, event.shiftKey);
          }}
          className="absolute inset-y-0 left-1 my-auto flex size-14 cursor-default items-center justify-center bg-accent text-on-accent opacity-0 outline-none transition-opacity duration-120 group-hover/line:opacity-100 focus-visible:opacity-100"
        >
          <Icon icon={Plus} size={12} />
        </Button>
      )}
      <span
        aria-hidden
        data-line-number
        {...press}
        className={cn(
          'w-26 shrink-0 text-right text-[0.857em] leading-[inherit] font-normal tabular-nums select-none',
          lit ? 'text-fg' : 'text-faint',
        )}
      >
        {number}
      </span>
      <span
        aria-hidden
        className={cn('w-8 shrink-0 select-none', SIGN_LOOK[line.kind])}
      >
        {SIGN[line.kind]}
      </span>
      <span>
        <CodeText
          text={line.text}
          parts={parts}
          mark={
            changed && !look?.faded
              ? {...changed, color: markOf(line, look)}
              : null
          }
          dim={line.kind === 'context'}
        />
      </span>
    </div>
  );
}

/** Drawn again only when the line changes, as a drag lights the ones it passes. */
const Line = memo(LineRow);
