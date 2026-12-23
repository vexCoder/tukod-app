import {DiffFile, type DiffFileOwner} from '@tukod/ui';
import {useMemo, useState} from 'react';
import {expanded, type LineSpan, spansToShow} from '../../utils/changes/expand';
import {type FoldMemory, shownAs} from '../../utils/changes/folds';
import {
  itemColor,
  type OwnedFile,
  ownerOfLine,
} from '../../utils/changes/views';
import {useReview, useTaskNotes} from './review-store';
import {useFileText} from './use-file-text';

export interface FileBlockProps {
  taskId: string;
  file: OwnedFile;
  /** The work item picked: its lines keep their colour, the rest fade. */
  picked: number | null;
  /** Its notes can only be read, as on a cancelled task. */
  readOnly?: boolean;
  /** The work items that changed it, as All changes names them. */
  owners?: readonly DiffFileOwner[];
  /** What the person did to it before. */
  memory: FoldMemory | undefined;
  /** Keeps what the person did to it now. */
  onRemember: (change: Omit<FoldMemory, 'fingerprint'>) => void;
}

/** The lines the person had shown around a file's changes, by their numbers in the file before. */
interface ShownLines {
  /** That file's text: once it is another, the numbers say nothing. */
  blob: string | null;
  spans: readonly LineSpan[];
}
const NONE_SHOWN: ShownLines = {blob: null, spans: []};

/**
 * One changed file of a task's Changes, as its file block: open or
 * collapsed and folded or not as the person left it, each line tinted by
 * the work items that changed it, with review notes under its lines, kept
 * for the task until they are asked for. The lines the diff leaves out can be
 * shown, and stay so while it changes.
 */
export function FileBlock({
  taskId,
  file,
  picked,
  readOnly = false,
  owners,
  memory,
  onRemember,
}: FileBlockProps) {
  const notes = useTaskNotes(taskId);
  const addNote = useReview(s => s.addNote);
  const editNote = useReview(s => s.editNote);
  const removeNotes = useReview(s => s.removeNotes);
  const shown = shownAs(file, memory);
  const {file: drawn, text} = useFileText(
    taskId,
    file,
    shown.open && shown.folded === null && file.binary === null,
  );
  const [shownLines, setShownLines] = useState<ShownLines>(NONE_SHOWN);
  const spans =
    shownLines.blob === drawn.blobs.before
      ? shownLines.spans
      : NONE_SHOWN.spans;
  const its = useMemo(
    () => notes.filter(n => n.path === file.path),
    [notes, file.path],
  );
  const more = useMemo(
    () =>
      expanded(
        drawn,
        text.after,
        spans,
        its.flatMap(n =>
          n.side === 'new' ? [{from: n.line, to: n.line}] : [],
        ),
      ),
    [drawn, text.after, spans, its],
  );
  return (
    <DiffFile
      file={more ?? drawn}
      text={text}
      onShowMore={
        more
          ? at =>
              setShownLines({
                blob: drawn.blobs.before,
                spans: [...spans, ...spansToShow(more, at)],
              })
          : undefined
      }
      open={shown.open}
      onOpenChange={open => onRemember({collapsed: !open})}
      folded={shown.folded}
      onUnfold={() => onRemember({unfolded: true})}
      owners={owners}
      tint={{colorOf: itemColor, only: picked}}
      notes={its}
      {...(!readOnly && {
        onAddNote: (at, text) =>
          addNote(taskId, {
            number: ownerOfLine(file, at, picked),
            path: file.path,
            side: at.side,
            line: at.line,
            code: at.code,
            text,
          }),
        onEditNote: (id, text) => editNote(taskId, id, text),
        onRemoveNote: id => removeNotes(taskId, [id]),
      })}
    />
  );
}
