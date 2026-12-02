import {DiffFile, type DiffFileOwner} from '@tukod/ui';
import {type FoldMemory, shownAs} from '../../utils/changes/folds';
import type {PatchFile} from '../../utils/changes/patch';
import {useReview, useTaskNotes} from './review-store';

export interface FileBlockProps {
  taskId: string;
  file: PatchFile;
  /** The work item whose changes these are: its review notes show on the lines. */
  number?: number;
  /** Its notes can only be read, as on a cancelled task. */
  readOnly?: boolean;
  /** The work items its changes come from, as Whole task names them. */
  owners?: readonly DiffFileOwner[];
  /** What the person did to it before. */
  memory: FoldMemory | undefined;
  /** Keeps what the person did to it now. */
  onRemember: (change: Omit<FoldMemory, 'fingerprint'>) => void;
  /** Whether it shows open until the person does something; it does by default. */
  openAtFirst?: boolean;
}

/**
 * One changed file of a task's Changes, as its file block: open or
 * collapsed and folded or not as the person left it, with a work item's
 * review notes on its lines, written and kept for the task until sent.
 */
export function FileBlock({
  taskId,
  file,
  number,
  readOnly = false,
  owners,
  memory,
  onRemember,
  openAtFirst = true,
}: FileBlockProps) {
  const notes = useTaskNotes(taskId);
  const addNote = useReview(s => s.addNote);
  const editNote = useReview(s => s.editNote);
  const removeNotes = useReview(s => s.removeNotes);
  const shown = shownAs(file, memory, openAtFirst);
  const writes = number !== undefined && !readOnly;
  return (
    <DiffFile
      file={file}
      open={shown.open}
      onOpenChange={open => onRemember({collapsed: !open})}
      folded={shown.folded}
      onUnfold={() => onRemember({unfolded: true})}
      owners={owners}
      notes={notes.filter(n => n.number === number && n.path === file.path)}
      {...(writes && {
        onAddNote: (at, text) =>
          addNote(taskId, {
            number,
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
