import {Button} from '@ui-sdk/react/button';
import {FlaskConical, ListChecks} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {BorderGlow} from '../../bits/BorderGlow';
import {cn} from '../../utils/cn';
import {useTheme} from '../../utils/theme';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';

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
  /** Its task's key, like `TUK-12`. */
  id: string;
  title: string;
  /** The first line of what it is. */
  description?: string;
  /** Its work items: how many are done, of how many. */
  items?: {done: number; total: number};
  /** Its test cases: how many passed, of how many. */
  tests?: {passed: number; total: number};
  /** The one line that matters most: what failed, what needs you, or what it is doing. */
  event?: ReactNode;
  /** At the end of its event line: an AgentSwitch, to stop or continue its agent. */
  action?: ReactNode;
  /** Ways on under its event line, like Try again. */
  actions?: ReactNode;
  /** What kind of change it is, like `feat`. */
  type?: string;
  /** Nothing more happens to it, as once it's cancelled, or while it goes: faint. */
  faint?: boolean;
  state?: CardState;
  /**
   * A move of it was just refused: a red edge, and a small shake as it lands
   * back. Give the card a new `key` for each refusal to shake it again.
   */
  refused?: boolean;
  /** Opens the task. */
  onOpen?: () => unknown;
  /** Opens it as another element, like a router's link. */
  render?: ComponentProps<typeof Button>['render'];
  className?: string;
}

/**
 * A task on the board: its title with its key top right as a hint, how many
 * of its work items and tests are done, what kind of change it is, a line of
 * description, and its one event line.
 */
export function KanbanCard({
  id,
  title,
  description,
  items,
  tests,
  type,
  event,
  action,
  actions,
  faint = false,
  state = 'idle',
  refused = false,
  onOpen,
  render,
  className,
}: KanbanCardProps) {
  const theme = useTheme();
  const body = (
    <div className="flex flex-col gap-8 px-14 py-12">
      <div className="flex items-start gap-8">
        <Button
          onClick={onOpen}
          render={render}
          className={cn(
            faint ? 'text-muted' : 'text-fg',
            'line-clamp-2 min-w-0 flex-1 cursor-default text-left text-heading font-semibold wrap-anywhere outline-none after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent-ink',
          )}
        >
          {title}
        </Button>
        <span className="shrink-0 font-mono text-small text-faint">{id}</span>
      </div>
      {(items || tests || type) && (
        <div className="flex items-center gap-12 text-small text-faint">
          {items && (
            <span
              className="flex items-center gap-4"
              aria-label={`${items.done} of ${items.total} work items done`}
            >
              <Icon
                icon={ListChecks}
                size={12}
                className={items.done === items.total ? 'text-done' : undefined}
              />
              <Count value={items.done} />/{items.total}
            </span>
          )}
          {tests && (
            <span
              className="flex items-center gap-4"
              aria-label={`${tests.passed} of ${tests.total} tests passed`}
            >
              <Icon icon={FlaskConical} size={12} />
              {tests.passed}/{tests.total}
            </span>
          )}
          {type && <span className="font-mono">{type}</span>}
        </div>
      )}
      {description && (
        <p className="truncate text-small text-muted">{description}</p>
      )}
      {action ? (
        <div className="flex items-start gap-8">
          <div className="flex min-w-0 flex-1 flex-col gap-4">{event}</div>
          {/* It takes no more height than the line. */}
          <span className="-my-2 -mr-4 inline-flex">{action}</span>
        </div>
      ) : (
        event
      )}
      {actions && (
        // Above the title's link, which covers the whole card.
        <div className="relative flex flex-wrap items-center gap-12">
          {actions}
        </div>
      )}
    </div>
  );
  if (state === 'idle' || refused) {
    return (
      <article
        aria-label={`${id} ${title}`}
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
      aria-label={`${id} ${title}`}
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
