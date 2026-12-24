import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {
  Binary,
  ChevronRight,
  FoldVertical,
  MessageSquare,
  UnfoldVertical,
} from 'lucide-react';
import {useMemo} from 'react';
import {cn} from '../../utils/cn';
import {languageOf} from '../../utils/highlight';
import {useHighlight} from '../../utils/use-highlight';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {DiffLines, type DiffTint} from './DiffLines';
import {PlusMinus} from './DiffMarks';
import {
  countOf,
  type DiffFileData,
  type DiffFileStatus,
  type DiffFileText,
  type DiffFolded,
  type DiffNoteData,
  type NotedLines,
  sizeOf,
} from './types';
import {useNoting} from './use-noting';

const STATUS: Record<
  DiffFileStatus,
  {letter: string; tone: string; label: string}
> = {
  added: {letter: 'A', tone: 'text-done', label: 'added'},
  modified: {letter: 'M', tone: 'text-working', label: 'modified'},
  deleted: {letter: 'D', tone: 'text-failed', label: 'deleted'},
  renamed: {letter: 'R', tone: 'text-hue-blue', label: 'renamed'},
};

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
  /** Comments on its lines. */
  notes?: readonly DiffNoteData[];
  /** Gives why it couldn't be kept, as `onEditNote` does. Without it, its lines take no comments. */
  onAddNote?: (at: NotedLines, text: string) => Promise<string | null>;
  onEditNote?: (id: string, text: string) => Promise<string | null>;
  onRemoveNote?: (id: string) => void;
}

/**
 * One changed file, as one block edge to edge: its header (status letter,
 * path, counts, notes, where it comes from) over its diff, which folds away
 * under its chevron. Hovering a line offers a + that opens a comment
 * under it; dragged from there, or from its number, about several. Big and generated files show folded until asked; binary files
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
  const status = STATUS[file.status];
  const language = open && !folded ? languageOf(file.path) : null;
  const before = useHighlight(text?.before ?? null, language);
  const after = useHighlight(text?.after ?? null, language);
  const lines = useMemo(() => file.hunks.flatMap(h => h.lines), [file.hunks]);
  const noting = useNoting(lines, notes);
  const left = notes.filter(note => note.state !== 'done').length;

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
              <span className="font-mono text-small break-all text-fg select-text">
                {file.path}
              </span>
            </CollapsibleTrigger>
            {file.oldPath && (
              <span className="font-mono text-small break-all text-faint select-text">
                from {file.oldPath}
              </span>
            )}
            <PlusMinus added={file.added} removed={file.removed} />
            <span className="flex-1" />
            {left > 0 && (
              <span
                aria-label={`${left} ${left === 1 ? 'comment' : 'comments'}`}
                className="flex items-center gap-4 text-small text-muted"
              >
                <Icon icon={MessageSquare} size={12} />
                {left}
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
              ) : (
                <>
                  {file.binary ? (
                    <BinaryNotice file={file} />
                  ) : (
                    file.hunks.length === 0 && (
                      <p className="px-16 py-6 text-small text-faint">
                        {file.mode
                          ? `Only its mode changed: ${file.mode.from} → ${file.mode.to}`
                          : 'An empty file'}
                      </p>
                    )
                  )}
                  <DiffLines
                    file={file}
                    lines={lines}
                    tint={tint}
                    colors={{before, after}}
                    onShowMore={onShowMore}
                    notes={notes}
                    noting={noting}
                    onAddNote={onAddNote}
                    onEditNote={onEditNote}
                    onRemoveNote={onRemoveNote}
                  />
                </>
              )}
            </div>
          </CollapsiblePanel>
        </Collapsible>
      </div>
    </section>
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
