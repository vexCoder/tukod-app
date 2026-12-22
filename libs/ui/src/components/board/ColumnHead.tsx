import {cn} from '../../utils/cn';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {Count} from '../marks/Count';

export interface ColumnHeadProps {
  name: string;
  color: ColumnColor;
  /** How many work items are in it. */
  count: number;
  className?: string;
}

/** A board column's head: its colour, name and count. */
export function ColumnHead({name, color, count, className}: ColumnHeadProps) {
  return (
    <h2
      aria-label={`${name}, ${count}`}
      className={cn(
        'flex items-center gap-8 px-4 pt-2 pb-4 text-body font-semibold text-fg',
        className,
      )}
    >
      <ColumnMark color={color} className="text-body font-semibold text-fg">
        {name}
      </ColumnMark>
      <Count value={count} className="font-normal text-small text-faint" />
    </h2>
  );
}
