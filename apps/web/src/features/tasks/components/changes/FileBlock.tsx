import {DiffFile, type DiffFileOwner} from '@tukod/ui';
import {useMemo, useState} from 'react';
import {messageOf} from '@/lib/api';
import {
  useAddCodeComment,
  useCodeComments,
  useEditCodeComment,
  useRemoveCodeComment,
} from '../../api/code-comments';
import {expanded, type LineSpan, spansToShow} from '../../utils/changes/expand';
import {type FoldMemory, shownAs} from '../../utils/changes/folds';
import {noteOf} from '../../utils/changes/notes';
import {
  itemColor,
  type OwnedFile,
  ownerOfLines,
} from '../../utils/changes/views';
import {useFileText} from './use-file-text';

export interface FileBlockProps {
  taskId: string;
  file: OwnedFile;
  /** The work item picked: its lines keep their colour, the rest fade. */
  picked: number | null;
  /** Its comments can only be read, as on a cancelled task. */
  readOnly?: boolean;
  /** The work items that changed it, as All changes names them. */
  owners?: readonly DiffFileOwner[];
  /** What the person did to it before. */
  memory: FoldMemory | undefined;
  /** Keeps what the person did to it now. */
  onRemember: (change: Omit<FoldMemory, 'fingerprint'>) => void;
  /** Hears why a comment couldn't be deleted, or `null` once one is. */
  onFailure: (why: string | null) => void;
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
 * the work items that changed it, with the person's comments under its
 * lines, the task's as soon as they are saved. The lines the diff leaves out can be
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
  onFailure,
}: FileBlockProps) {
  const {data: comments} = useCodeComments(taskId);
  const add = useAddCodeComment(taskId);
  const edit = useEditCodeComment(taskId);
  const remove = useRemoveCodeComment(taskId);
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
    () => comments.filter(c => c.path === file.path).map(noteOf),
    [comments, file.path],
  );
  const numberOf = (id: string) => comments.find(c => c.id === id)!.number;
  const more = useMemo(
    () =>
      expanded(
        drawn,
        text.after,
        spans,
        its.flatMap(n => (n.to.side === 'new' ? [n.numbers] : [])),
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
        onAddNote: (at, words) =>
          whyNot(
            add.mutateAsync({
              taskId,
              path: file.path,
              place: at,
              item: ownerOfLines(more ?? drawn, at, picked),
              text: words,
            }),
          ),
        onEditNote: (id, words) =>
          whyNot(edit.mutateAsync({taskId, number: numberOf(id), text: words})),
        onRemoveNote: id =>
          void whyNot(remove.mutateAsync({taskId, number: numberOf(id)})).then(
            onFailure,
          ),
      })}
    />
  );
}

/** Why it failed, or `null` once it is done. */
async function whyNot(doing: Promise<unknown>): Promise<string | null> {
  try {
    await doing;
    return null;
  } catch (e) {
    return messageOf(e);
  }
}
