import {Button} from '@ui-sdk/react/button';
import {FileDiff, FlaskConical, Gauge} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {BorderGlow} from '../../bits/BorderGlow';
import {cn} from '../../utils/cn';
import {useTheme} from '../../utils/theme';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';
import {nearFull, shareOf} from '../context/context';

/** idle: nothing runs. working: its agent works, the glow runs round. failed: it hit an error, the glow is still and red. */
export type CardState = 'idle' | 'working' | 'failed';

/** The glows, in each theme's status colours (styles.css). */
const GLOW = {
  dark: {
    working: {
      glowColor: '42 74 59',
      colors: ['#e4b64b', '#f0cd7a', '#c99a2e'],
    },
    failed: {
      glowColor: '3 75 60',
      colors: ['#e5534b', '#ee8a84', '#c43c35'],
    },
  },
  wove: {
    working: {
      glowColor: '41 64 53',
      colors: ['#d4a33a', '#e2bd68', '#bc8a24'],
    },
    failed: {
      glowColor: '3 71 41',
      colors: ['#b3261e', '#d0605a', '#8f1e18'],
    },
  },
} as const;

export interface KanbanCardProps {
  /** Its work item's number, like 3 for W3. */
  number: number;
  title: string;
  /** The first line of what it is. */
  description?: string;
  /** Its test cases: how many passed, of how many. */
  tests?: {passed: number; total: number};
  /** Its diff so far. */
  diff?: {added: number; removed: number};
  /** How full its agent's context is. It shows only from 85%, as a warning. */
  context?: {used: number; size: number} | null;
  /** The one line that matters most: what failed, what needs you, or what it is doing. */
  event?: ReactNode;
  /** Ways on under its event line, like Keep going and Stop here. */
  actions?: ReactNode;
  tags?: readonly string[];
  state?: CardState;
  /**
   * A move of it was just refused: a red edge, and a small shake as it lands
   * back. Give the card a new `key` for each refusal to shake it again.
   */
  refused?: boolean;
  /** Opens the work item. */
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: ComponentProps<typeof Button>['render'];
  className?: string;
}

/**
 * A work item on the board: its title with its number top right as a hint,
 * its tests and diff, a line of description, its one event line, and every tag.
 */
export function KanbanCard({
  number,
  title,
  description,
  tests,
  diff,
  event,
  actions,
  tags = [],
  context = null,
  state = 'idle',
  refused = false,
  onOpen,
  render,
  className,
}: KanbanCardProps) {
  const theme = useTheme();
  // How full its context is, only once near full.
  const share = context ? shareOf(context.used, context.size) : 0;
  const full = context && nearFull(share) ? share : null;
  const body = (
    <div className="flex flex-col gap-8 px-14 py-12">
      <div className="flex items-start gap-8">
        <Button
          onClick={onOpen}
          render={render}
          className="line-clamp-2 min-w-0 flex-1 cursor-default text-left text-heading font-semibold wrap-anywhere text-fg outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent-ink"
        >
          {title}
        </Button>
        <span className="shrink-0 font-mono text-small text-faint">
          W{number}
        </span>
      </div>
      {(tests || diff || full) && (
        <div className="flex items-center gap-12 text-small text-faint">
          {tests && (
            <span
              className="flex items-center gap-4"
              aria-label={`${tests.passed} of ${tests.total} tests passed`}
            >
              <Icon icon={FlaskConical} size={12} />
              {tests.passed}/{tests.total}
            </span>
          )}
          {diff && (
            <span
              className="flex items-center gap-4 font-mono"
              aria-label={`${diff.added} lines added, ${diff.removed} removed`}
            >
              <Icon icon={FileDiff} size={12} />
              <span className="text-done">
                +<Count value={diff.added} />
              </span>
              <span className="text-failed">
                −<Count value={diff.removed} />
              </span>
            </span>
          )}
          {full && (
            <span
              // It fades in once as the session passes 85%, then stays still.
              className="flex items-center gap-4 text-small text-needs-you transition-opacity duration-180 starting:opacity-0"
              aria-label={`Context ${full}% used`}
            >
              <Icon icon={Gauge} size={12} />
              <Count value={full} />%
            </span>
          )}
        </div>
      )}
      {description && (
        <p className="truncate text-small text-muted">{description}</p>
      )}
      {event}
      {actions && (
        // Above the title's link, which covers the whole card.
        <div className="relative flex flex-wrap items-center gap-12">
          {actions}
        </div>
      )}
      {tags.length > 0 && (
        <ul aria-label="Tags" className="flex flex-wrap gap-6">
          {tags.map(tag => (
            <li
              key={tag}
              className="max-w-full truncate bg-chip px-8 py-4 text-small text-muted"
            >
              {tag}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
  if (state === 'idle' || refused) {
    return (
      <article
        aria-label={`W${number} ${title}`}
        data-state={state}
        data-refused={refused ? '' : undefined}
        className={cn(
          'relative border bg-raised transition-[border-color,translate] duration-120',
          refused
            ? 'border-failed motion-safe:animate-shake'
            : 'border-control hover:border-dash motion-safe:hover:-translate-y-px',
          className,
        )}
      >
        {body}
      </article>
    );
  }
  return (
    <article
      aria-label={`W${number} ${title}`}
      data-state={state}
      className={cn('relative', className)}
    >
      <BorderGlow
        motion={state === 'working' ? 'spin' : 'still'}
        backgroundColor="var(--color-raised)"
        {...GLOW[theme][state]}
      >
        {body}
      </BorderGlow>
    </article>
  );
}
