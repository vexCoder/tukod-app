import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {ChevronRight} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {InGroup} from './in-group';

export interface ListGroupProps {
  /** Before its title, like a status's icon. */
  icon?: ReactNode;
  title: string;
  /** The title is a path, shown mono. */
  mono?: boolean;
  /** How many rows it holds. */
  count?: number;
  /** After the count, like `in this order`. */
  note?: string;
  /** At the band's end, like a menu of what can be done with it. */
  actions?: ReactNode;
  /** Its rows. */
  children: ReactNode;
  /** Whether it starts open. It opens and closes from its band. */
  defaultOpen?: boolean;
  className?: string;
}

/** A faint band over a list's rows, opening and closing them. */
export function ListGroup({
  icon,
  title,
  mono,
  count,
  note,
  actions,
  children,
  defaultOpen = true,
  className,
}: ListGroupProps) {
  return (
    <Collapsible defaultOpen={defaultOpen} className={className}>
      <div className="relative">
        <CollapsibleTrigger
          aria-label={[title, count, note]
            .filter(p => p !== undefined)
            .join(', ')}
          className="group flex h-band w-full cursor-default items-center gap-8 bg-band px-20 text-left outline-none focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink"
        >
          <Icon
            icon={ChevronRight}
            size={12}
            className="text-faint transition-transform duration-120 group-data-open:rotate-90"
          />
          {icon}
          <span
            className={cn(
              'font-semibold text-fg-soft',
              mono ? 'font-mono text-small' : 'text-body',
            )}
          >
            {title}
          </span>
          {count !== undefined && (
            <span className="text-small text-faint">{count}</span>
          )}
          {note && <span className="text-small text-faint">· {note}</span>}
        </CollapsibleTrigger>
        {actions && (
          <span className="absolute inset-y-0 right-20 flex items-center gap-6">
            {actions}
          </span>
        )}
      </div>
      <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        <InGroup.Provider value>{children}</InGroup.Provider>
      </CollapsiblePanel>
    </Collapsible>
  );
}
