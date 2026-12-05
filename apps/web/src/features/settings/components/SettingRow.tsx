import {cn, Icon} from '@tukod/ui';
import type {LucideIcon} from 'lucide-react';
import {type ReactNode, useId} from 'react';
import type {CodingAgent} from '@/lib/api';
import {AgentBadge} from './AgentMarks';

export interface SettingRowProps {
  /** Its mark, 14; or a coding agent, whose badge stands in for it. */
  icon: LucideIcon | Pick<CodingAgent, 'id' | 'name'>;
  name: string;
  /** Its value and actions, from 208 along the page. */
  children: ReactNode;
  /** Lines under it, lined up with the values. */
  below?: ReactNode;
  /** Taller, its name at the top, as Theme's cards are. */
  tall?: boolean;
}

/**
 * One setting on a Settings page (handover §8, A settings row): its mark,
 * its name 150 wide, then its value and actions, which start 208 from the
 * page's left on every row; lines under it are indented as far.
 */
export function SettingRow({
  icon,
  name,
  children,
  below,
  tall,
}: SettingRowProps) {
  const id = useId();
  const badge = typeof icon === 'object' && 'id' in icon;
  return (
    <section aria-labelledby={id} className="flex flex-col">
      <div
        className={cn(
          'flex gap-12 px-20',
          tall ? 'items-start pt-12 pb-16' : 'h-row items-center',
        )}
      >
        <span className="flex h-20 shrink-0 items-center gap-12">
          {badge ? (
            <AgentBadge agent={icon} />
          ) : (
            <Icon icon={icon} size={14} className="text-muted" />
          )}
          <h2
            id={id}
            className={cn(
              'truncate text-body text-fg',
              badge ? 'w-148' : 'w-150',
            )}
          >
            {name}
          </h2>
        </span>
        <div
          className={cn(
            'flex min-w-0 flex-1 gap-12',
            tall ? 'flex-wrap items-start' : 'items-center',
          )}
        >
          {children}
        </div>
      </div>
      {below && (
        <div className="flex flex-col gap-4 pr-20 pb-12 pl-208 text-small text-faint">
          {below}
        </div>
      )}
    </section>
  );
}
