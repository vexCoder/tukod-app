import {GitCompare, MessageSquare} from 'lucide-react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {DiffTotals, Updating} from './DiffMarks';

export type ChangesHeadProps = {
  files: number;
  added: number;
  removed: number;
  /** What it says under the title, like what it is against. */
  line?: string;
  /** Its line says what an agent does to it now, with an amber dot. */
  live?: boolean;
  /** How many review notes the task has that aren't sent yet. */
  notes?: number;
  /** Asks for changes, with the notes. Left out, there's no asking. */
  onSend?: () => unknown;
} & (
  | {kind: 'item'; number: number; title: string; color: ColumnColor}
  | {kind: 'whole'}
);

/**
 * The head over what the Changes page shows on its right: a work item's
 * colour, number and title, or All changes; with the totals, the review
 * notes not sent yet, and the way to ask for changes.
 */
export function ChangesHead(props: ChangesHeadProps) {
  const {files, added, removed, line, live = false, notes = 0, onSend} = props;
  return (
    <header className="flex flex-col gap-8 px-16 pt-16 pb-4">
      <div className="flex flex-wrap items-center gap-10">
        {props.kind === 'item' ? (
          <>
            <ColumnMark color={props.color} decorative />
            <span className="font-mono text-small text-faint">
              W{props.number}
            </span>
            <h2 className="min-w-0 text-title font-semibold break-words text-fg">
              {props.title}
            </h2>
          </>
        ) : (
          <>
            <Icon icon={GitCompare} size={16} className="text-muted" />
            <h2 className="text-title font-semibold text-fg">All changes</h2>
          </>
        )}
        <DiffTotals
          files={files}
          added={added}
          removed={removed}
          className="ml-auto"
        />
        {notes > 0 && (
          <span className="flex items-center gap-6 text-small text-muted">
            <Icon icon={MessageSquare} size={12} />
            {notes} {notes === 1 ? 'note' : 'notes'}
          </span>
        )}
        {onSend && <TextAction onClick={onSend}>Request changes</TextAction>}
      </div>
      {line &&
        (live ? (
          <Updating>{line}</Updating>
        ) : (
          <p
            className={cn(
              'text-small',
              props.kind === 'whole' ? 'font-mono text-faint' : 'text-muted',
            )}
          >
            {line}
          </p>
        ))}
    </header>
  );
}
