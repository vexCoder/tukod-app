import {GitCompare} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {DiffTotals, Updating} from './DiffMarks';

export type ChangesHeadProps = {
  /** What it says under the title, like what it is against. */
  line?: string;
  /** Its line says what an agent does to it now, with an amber dot. */
  live?: boolean;
  /** Before the way to ask for changes, like the code font's button. */
  tools?: ReactNode;
  /** How many open comments the task has that aren't sent yet, all of which go. */
  notes?: number;
  /** Asks for changes, with the comments. Left out, there's no asking. */
  onSend?: () => unknown;
} & (
  | {
      kind: 'item';
      number: number;
      title: string;
      color: ColumnColor;
      /** Its own lines, and the files they are in. */
      files: number;
      added: number;
      removed: number;
    }
  | {kind: 'whole'}
);

/**
 * The head over what the Changes page shows on its right: a work item's
 * colour, number, title and totals, or All changes, whose totals the window
 * bar has; and the way to ask for changes, with how many comments go with it.
 */
export function ChangesHead(props: ChangesHeadProps) {
  const {line, live = false, tools, notes = 0, onSend} = props;
  return (
    <header className="flex items-start gap-10 px-16 pt-16 pb-4">
      <div className="flex min-w-0 flex-1 flex-col gap-4">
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
              <DiffTotals
                files={props.files}
                added={props.added}
                removed={props.removed}
              />
            </>
          ) : (
            <>
              <Icon icon={GitCompare} size={16} className="text-muted" />
              <h2 className="text-title font-semibold text-fg">All changes</h2>
            </>
          )}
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
      </div>
      {tools}
      {onSend && (
        <TextAction onClick={onSend} className="h-control shrink-0">
          {notes > 0 ? `Request changes, ${notes}` : 'Request changes'}
        </TextAction>
      )}
    </header>
  );
}
