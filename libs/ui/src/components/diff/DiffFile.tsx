import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {
  Binary,
  ChevronDown,
  ChevronRight,
  ChevronsUpDown,
  ChevronUp,
  FoldVertical,
  MessageSquare,
  Plus,
  UnfoldVertical,
} from 'lucide-react';
import {motion} from 'motion/react';
import {
  Fragment,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {cn} from '../../utils/cn';
import {type CodeLine, languageOf} from '../../utils/highlight';
import {EASE_OUT} from '../../utils/motion';
import {useHighlight} from '../../utils/use-highlight';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type CodeSpan, CodeText} from '../code/CodeText';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {changedWords} from './changed-words';
import {PlusMinus} from './DiffMarks';
import {NoteEditor, SavedNote} from './DiffNote';
import {
  anchorOf,
  countOf,
  type DiffFileData,
  type DiffFileStatus,
  type DiffFileText,
  type DiffFolded,
  type DiffHunkData,
  type DiffLineData,
  type DiffNoteData,
  type NoteAnchor,
  sizeOf,
} from './types';

const STATUS: Record<
  DiffFileStatus,
  {letter: string; tone: string; label: string}
> = {
  added: {letter: 'A', tone: 'text-done', label: 'added'},
  modified: {letter: 'M', tone: 'text-working', label: 'modified'},
  deleted: {letter: 'D', tone: 'text-failed', label: 'deleted'},
  renamed: {letter: 'R', tone: 'text-hue-blue', label: 'renamed'},
};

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

/** A work item the file's changes come from, as All changes names them. */
export interface DiffFileOwner {
  /** Like `W1`. */
  label: string;
  color: ColumnColor;
  /** Picks it. */
  onPick: () => void;
}

export interface DiffFileProps {
  file: DiffFileData;
  /** Its whole text, to colour its lines by; they are plain without it. */
  text?: DiffFileText;
  /** Its diff shows under its header; collapsed, only its header does. */
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Why it shows folded, until the person asks for its diff; `null` shows the diff. */
  folded?: DiffFolded | null;
  onUnfold?: () => void;
  /**
   * Shows more of the lines hidden before the hunk at `at`, or after the last
   * one when it is past it. Without it, no button offers them.
   */
  onShowMore?: (at: number) => void;
  /** The work items its changes come from, at its header's end. */
  owners?: readonly DiffFileOwner[];
  /** Tints each line with the colours of the work items that changed it. */
  tint?: DiffTint;
  /** Review notes on its lines, drafts until sent. */
  notes?: readonly DiffNoteData[];
  /** Without it, its lines take no notes. `code` is the line's text. */
  onAddNote?: (at: NoteAnchor & {code: string}, text: string) => void;
  onEditNote?: (id: string, text: string) => void;
  onRemoveNote?: (id: string) => void;
}

/** What is being written in the file now: a new note under a line, or a saved one again. */
type Writing = {at: NoteAnchor; code: string} | {id: string} | null;

const sameAnchor = (a: NoteAnchor, b: NoteAnchor) =>
  a.side === b.side && a.line === b.line;

/**
 * One changed file, as one block edge to edge: its header (status letter,
 * path, counts, notes, where it comes from) over its diff, which folds away
 * under its chevron. Hovering a line offers a + that opens a review note
 * under it. Big and generated files show folded until asked; binary files
 * say only that they changed.
 */
export function DiffFile({
  file,
  text,
  open,
  onOpenChange,
  folded = null,
  onUnfold,
  onShowMore,
  owners = [],
  tint,
  notes = [],
  onAddNote,
  onEditNote,
  onRemoveNote,
}: DiffFileProps) {
  const [writing, setWriting] = useState<Writing>(null);
  const status = STATUS[file.status];
  const language = open && !folded ? languageOf(file.path) : null;
  const before = useHighlight(text?.before ?? null, language);
  const after = useHighlight(text?.after ?? null, language);
  const placed = new Set(
    file.hunks.flatMap(h =>
      h.lines.flatMap(line => {
        const at = anchorOf(line);
        return at ? [`${at.side}:${at.line}`] : [];
      }),
    ),
  );
  const orphans = notes.filter(n => !placed.has(`${n.side}:${n.line}`));
  const notesProps: NotesProps = {
    notes,
    writing,
    setWriting,
    onAddNote,
    onEditNote,
    onRemoveNote,
  };

  return (
    // The slide in is its content's: whoever scrolls to the file finds it
    // where it will be.
    <section aria-label={file.path} data-status={file.status}>
      <div className="transition-[opacity,translate] duration-180 ease-out starting:opacity-0 motion-safe:starting:-translate-y-4">
        <Collapsible open={open} onOpenChange={next => onOpenChange(next)}>
          <div className="flex flex-wrap items-center gap-x-10 gap-y-4 border-b border-line bg-band px-16 py-8">
            <CollapsibleTrigger
              aria-label={file.path}
              className="group flex min-w-0 cursor-default items-center gap-10 text-left outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
            >
              <Icon
                icon={ChevronRight}
                size={12}
                className="text-faint transition-transform duration-120 group-data-open:rotate-90"
              />
              <span
                title={status.label}
                data-letter={status.letter}
                className={cn(
                  'flex size-14 shrink-0 items-center justify-center font-mono text-caption font-semibold',
                  status.tone,
                )}
              >
                {status.letter}
              </span>
              <span className="font-mono text-small break-all text-fg">
                {file.path}
              </span>
            </CollapsibleTrigger>
            {file.oldPath && (
              <span className="font-mono text-small break-all text-faint">
                from {file.oldPath}
              </span>
            )}
            <PlusMinus added={file.added} removed={file.removed} />
            <span className="flex-1" />
            {notes.length > 0 && (
              <span
                aria-label={`${notes.length} review ${notes.length === 1 ? 'note' : 'notes'}`}
                className="flex items-center gap-4 text-small text-muted"
              >
                <Icon icon={MessageSquare} size={12} />
                {notes.length}
              </span>
            )}
            {owners.map(owner => (
              <Button
                key={owner.label}
                onClick={owner.onPick}
                className="flex cursor-default items-center gap-6 font-mono text-small text-faint outline-none transition-colors duration-120 hover:text-fg-soft focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink"
              >
                <ColumnMark color={owner.color} decorative />
                {owner.label}
              </Button>
            ))}
          </div>
          <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
            <div className="bg-code">
              {folded ? (
                <FoldedNotice folded={folded} onUnfold={onUnfold} />
              ) : file.binary ? (
                <BinaryNotice file={file} />
              ) : file.hunks.length === 0 ? (
                <p className="px-16 py-6 text-small text-faint">
                  {file.mode
                    ? `Only its mode changed: ${file.mode.from} → ${file.mode.to}`
                    : 'An empty file'}
                </p>
              ) : (
                <Hunks
                  file={file}
                  tint={tint}
                  colors={{before, after}}
                  onShowMore={onShowMore}
                  {...notesProps}
                />
              )}
              {!folded && orphans.length > 0 && (
                <div className="flex flex-col gap-6 pt-6 pr-16 pb-10 pl-52">
                  {orphans.map(note => (
                    <NoteRow
                      key={note.id}
                      note={note}
                      where={`line ${note.line}, no longer in the diff`}
                      {...notesProps}
                    />
                  ))}
                </div>
              )}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </section>
  );
}

interface NotesProps {
  notes: readonly DiffNoteData[];
  writing: Writing;
  setWriting: (writing: Writing) => void;
  onAddNote?: DiffFileProps['onAddNote'];
  onEditNote?: DiffFileProps['onEditNote'];
  onRemoveNote?: DiffFileProps['onRemoveNote'];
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

/** The coloured parts of the file's lines on each side, in order. */
interface Colors {
  before: readonly CodeLine[] | null;
  after: readonly CodeLine[] | null;
}

function Hunks({
  file,
  tint,
  colors,
  onShowMore,
  ...notes
}: {
  file: DiffFileData;
  tint?: DiffTint;
  colors: Colors;
  onShowMore?: (at: number) => void;
} & NotesProps) {
  const flash = useFlashes(file.hunks);
  const changed = useMemo(
    () => file.hunks.map(h => changedWords(h.lines)),
    [file.hunks],
  );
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
        <span className="min-w-0 truncate whitespace-pre">{hunk.header}</span>
      </p>
      <Scroller>
        {width =>
          hunk.lines.map((line, place) => (
            <Fragment key={place}>
              <Line
                line={line}
                tint={tint}
                parts={
                  line.kind === 'remove'
                    ? colors.before?.[line.oldNumber! - 1]
                    : colors.after?.[line.newNumber! - 1]
                }
                changed={changed[at]?.get(place)}
                {...notes}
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
              <LineNotes line={line} width={width} {...notes} />
            </Fragment>
          ))
        }
      </Scroller>
    </div>
  ));
  return (
    <>
      {hunks}
      {onShowMore && (file.hiddenBelow ?? 0) > 0 && (
        <p className="flex h-26 items-center bg-hunk px-16">
          <ShowMore way="down" onClick={() => onShowMore(file.hunks.length)} />
        </p>
      )}
    </>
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

function Line({
  line,
  tint,
  parts,
  changed,
  notes: _notes,
  writing: _writing,
  setWriting,
  onAddNote,
}: {
  line: DiffLineData;
  tint?: DiffTint;
  parts?: CodeLine;
  /** The words in it that changed. */
  changed?: CodeSpan;
} & NotesProps) {
  const at = anchorOf(line);
  const look = lookOf(line, tint);
  const number = line.kind === 'remove' ? line.oldNumber : line.newNumber;
  return (
    <div
      data-kind={line.kind}
      data-owners={line.owners?.join(' ') || undefined}
      data-faded={look?.faded ? '' : undefined}
      title={look?.label}
      style={look?.fill ? {backgroundImage: look.fill} : undefined}
      className={cn(
        'diff-text group/line relative flex gap-10 px-16 whitespace-pre text-fg transition-[background-color,opacity] duration-120 hover:bg-hover',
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
      {onAddNote && at && (
        <Button
          aria-label={`Add a review note on line ${at.line}`}
          onClick={() => setWriting({at, code: line.text})}
          className="absolute inset-y-0 left-1 my-auto flex size-14 cursor-default items-center justify-center bg-accent text-on-accent opacity-0 outline-none transition-opacity duration-120 group-hover/line:opacity-100 focus-visible:opacity-100"
        >
          <Icon icon={Plus} size={12} />
        </Button>
      )}
      <span
        aria-hidden
        data-line-number
        className="w-26 shrink-0 text-right text-[0.857em] leading-[inherit] font-normal text-faint tabular-nums select-none"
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

/** The notes under a line, and the one being written there. */
function LineNotes({
  line,
  width,
  ...props
}: {line: DiffLineData; width: number} & NotesProps) {
  const at = anchorOf(line);
  if (!at) return null;
  const here = props.notes.filter(n => sameAnchor(n, at));
  const {writing} = props;
  const adding =
    writing !== null && 'at' in writing && sameAnchor(writing.at, at)
      ? writing
      : null;
  if (here.length === 0 && !adding) return null;
  return (
    <div
      // It stays in view while the lines scroll sideways.
      style={{width: width || undefined}}
      className="sticky left-0 flex flex-col gap-6 pt-6 pr-16 pb-10 pl-52"
    >
      {here.map(note => (
        <NoteRow key={note.id} note={note} {...props} />
      ))}
      {adding && (
        <NoteEditor
          onCancel={() => props.setWriting(null)}
          onSave={text => {
            props.onAddNote?.({...adding.at, code: adding.code}, text);
            props.setWriting(null);
          }}
        />
      )}
    </div>
  );
}

function NoteRow({
  note,
  where,
  writing,
  setWriting,
  onEditNote,
  onRemoveNote,
}: {note: DiffNoteData; where?: string} & NotesProps) {
  if (writing !== null && 'id' in writing && writing.id === note.id) {
    return (
      <NoteEditor
        initial={note.text}
        onCancel={() => setWriting(null)}
        onSave={text => {
          onEditNote?.(note.id, text);
          setWriting(null);
        }}
      />
    );
  }
  return (
    <SavedNote
      text={note.text}
      where={where}
      onEdit={onEditNote && (() => setWriting({id: note.id}))}
      onRemove={onRemoveNote && (() => onRemoveNote(note.id))}
    />
  );
}

function FoldedNotice({
  folded,
  onUnfold,
}: {
  folded: DiffFolded;
  onUnfold?: () => void;
}) {
  return (
    <div className="flex flex-col items-center gap-6 px-20 py-16 text-center">
      <Icon icon={FoldVertical} size={16} className="text-faint" />
      <p className="text-body text-fg-soft">
        Folded: {countOf(folded.lines)} changed{' '}
        {folded.lines === 1 ? 'line' : 'lines'}
        {folded.generated && ', a generated file'}
      </p>
      <p className="text-small text-faint">
        Big and generated files open folded, so the page stays quick.
      </p>
      {onUnfold && (
        <TextAction kind="link" icon={UnfoldVertical} onClick={onUnfold}>
          Show the diff
        </TextAction>
      )}
    </div>
  );
}

/**
 * A binary file's sizes, as far as they are known: before → after, a new
 * one's size after, a deleted one's size before.
 */
function sizesOf(file: DiffFileData): string | null {
  const {oldSize = null, newSize = null} = file.binary ?? {};
  if (file.status === 'added')
    return newSize === null ? null : `New · ${sizeOf(newSize)}`;
  if (file.status === 'deleted')
    return oldSize === null ? null : `Deleted · ${sizeOf(oldSize)}`;
  if (oldSize === null || newSize === null) return null;
  return `${sizeOf(oldSize)} → ${sizeOf(newSize)}`;
}

function BinaryNotice({file}: {file: DiffFileData}) {
  const sizes = sizesOf(file);
  return (
    <div className="flex flex-col items-center gap-6 px-20 py-16 text-center">
      <Icon icon={Binary} size={16} className="text-faint" />
      <p className="text-body text-fg-soft">Binary file changed</p>
      {sizes && <p className="font-mono text-small text-faint">{sizes}</p>}
    </div>
  );
}
