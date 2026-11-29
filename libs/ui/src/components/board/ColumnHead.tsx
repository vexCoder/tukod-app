import {Bot, User} from 'lucide-react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {type ColumnColor, ColumnMark} from '../marks/ColumnMark';
import {Count} from '../marks/Count';

export interface ColumnHeadProps {
  name: string;
  color: ColumnColor;
  /** How many work items are in it. */
  count: number;
  /** Who works its items: you, or an agent like Claude Code, named. */
  worker: {kind: 'you'} | {kind: 'agent'; name: string};
  className?: string;
}

/** A board column's head: its colour, name, count, and who works it. */
export function ColumnHead({
  name,
  color,
  count,
  worker,
  className,
}: ColumnHeadProps) {
  const by = worker.kind === 'you' ? 'Needs you' : `${worker.name} works it`;
  return (
    <h2
      aria-label={`${name}, ${count}, ${by}`}
      className={cn(
        'flex items-center gap-8 px-4 pt-2 pb-4 text-body font-semibold text-fg',
        className,
      )}
    >
      <ColumnMark color={color} className="text-body font-semibold text-fg">
        {name}
      </ColumnMark>
      <Count value={count} className="font-normal text-small text-faint" />
      <span className="flex-1" />
      <Icon
        key={worker.kind}
        icon={worker.kind === 'you' ? User : Bot}
        className="text-muted transition-opacity duration-180 starting:opacity-0"
      />
    </h2>
  );
}
