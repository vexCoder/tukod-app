import {SavedNote} from '@tukod/ui';
import {type CodeComment, messageOf} from '@/lib/api';
import {useRemoveCodeComment} from '../../api/code-comments';
import {linesOf, noteOf} from '../../utils/changes/notes';

export interface GoneCommentsProps {
  taskId: string;
  /** The comments on files the task no longer changes. */
  comments: readonly CodeComment[];
  /** They can only be read, as on a cancelled task. */
  readOnly: boolean;
  /** Hears why one couldn't be deleted, or `null` once one is. */
  onFailure: (why: string | null) => void;
}

/** The comments whose file is no longer in the diff, after the files that are: to read and delete. */
export function GoneComments({
  taskId,
  comments,
  readOnly,
  onFailure,
}: GoneCommentsProps) {
  const remove = useRemoveCodeComment(taskId);
  if (comments.length === 0) return null;
  return (
    <section
      aria-label="Comments on files no longer in the diff"
      className="flex flex-col *:not-first:-mt-px"
    >
      {comments.map(comment => {
        const {name, text, state, outcome} = noteOf(comment);
        return (
          <SavedNote
            key={comment.id}
            name={name}
            about={`${comment.path}, ${linesOf(comment.place)}, no longer in the diff`}
            text={text}
            state={state}
            outcome={outcome}
            onRemove={
              readOnly
                ? undefined
                : () =>
                    remove.mutate(
                      {taskId, number: comment.number},
                      {
                        onSuccess: () => onFailure(null),
                        onError: e => onFailure(messageOf(e)),
                      },
                    )
            }
          />
        );
      })}
    </section>
  );
}
