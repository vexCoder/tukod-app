import {CircleDashed, GitCompare, MessageSquare} from 'lucide-react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {DiffTotals, Updating} from './DiffMarks';

interface Totals {
  files: number;
  added: number;
  removed: number;
}

export type ChangesHeadProps = Totals & {
  /** What it says under the title, like what it is against. */
  line?: string;
} & (
    | {
        kind: 'item';
        number: number;
        title: string;
        column?: {name: string; color: ColumnColor} | null;
        /** Its agents are working on it: its line says so, with an amber dot. */
        live?: boolean;
        /** How many review notes wait to be sent to it. */
        notes?: number;
        /** Sends its review notes. Return a Promise to keep it pending until it settles. */
        onSend?: () => unknown;
      }
    | {kind: 'whole' | 'loose'}
  );

/**
 * The head over what the Changes page shows on its right: a work item's
 * number, title, column and totals, with its review notes and Send while
 * it has some; or the whole task's, or what no work item made.
 */
export function ChangesHead(props: ChangesHeadProps) {
  const {files, added, removed, line} = props;
  const totals = (
    <DiffTotals
      files={files}
      added={added}
      removed={removed}
      className="ml-auto"
    />
  );
  return (
    <header className="flex flex-col gap-8 px-16 pt-16 pb-4">
      <div className="flex flex-wrap items-center gap-10">
        {props.kind === 'item' ? (
          <>
            <span className="font-mono text-small text-faint">
              W{props.number}
            </span>
            <h2 className="min-w-0 text-title font-semibold break-words text-fg">
              {props.title}
            </h2>
            {props.column && (
              <ColumnMark color={props.column.color} className="text-fg-soft">
                {props.column.name}
              </ColumnMark>
            )}
            {totals}
            {(props.notes ?? 0) > 0 && (
              <>
                <span className="flex items-center gap-6 text-small text-muted">
                  <Icon icon={MessageSquare} size={12} />
                  {props.notes} {props.notes === 1 ? 'note' : 'notes'}
                </span>
                {props.onSend && (
                  <TextAction onClick={props.onSend}>
                    Send to W{props.number}
                  </TextAction>
                )}
              </>
            )}
          </>
        ) : (
          <>
            <Icon
              icon={props.kind === 'whole' ? GitCompare : CircleDashed}
              size={16}
              className={props.kind === 'whole' ? 'text-muted' : 'text-faint'}
            />
            <h2 className="text-title font-semibold text-fg">
              {props.kind === 'whole' ? 'Whole task' : 'Not from a work item'}
            </h2>
            {totals}
          </>
        )}
      </div>
      {line &&
        (props.kind === 'item' && props.live ? (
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
