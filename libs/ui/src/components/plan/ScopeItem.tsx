import {Button} from '@ui-sdk/react/button';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {useEntering} from '../lists/SlideList';
import {TaggedText} from '../marks/TaskTags';
import {MARK_COLUMN, NUMBER_COLUMN} from './columns';
import {RowActions} from './PlanItems';

/** How much could break by a change, by the backend's names. */
export type Impact = 'low' | 'medium' | 'high';

/** One place a task changes. */
export interface ScopePlace {
  /** Its own in the task, like 2 for S2. */
  number: number;
  /** The app, package or repo it is in. */
  scope: string;
  /** The folder or file in it. */
  module: string;
  changes: string;
  impact: Impact;
  notes: string;
}

const IMPACT: Record<Impact, {label: string; bars: number; tone: string}> = {
  low: {label: 'Low impact', bars: 1, tone: 'text-faint'},
  medium: {label: 'Medium impact', bars: 2, tone: 'text-fg-soft'},
  high: {label: 'High impact', bars: 3, tone: 'text-hue-amber'},
};

/** How high each of the three bars is. */
const BARS = ['h-4', 'h-7', 'h-10'];

/** How much could break: one to three bars, high in amber, and the words while hovered. */
export function ImpactMark({
  impact,
  decorative = false,
}: {
  impact: Impact;
  /** The words are beside it. */
  decorative?: boolean;
}) {
  const {label, bars, tone} = IMPACT[impact];
  return (
    <span
      {...(decorative
        ? {'aria-hidden': true}
        : {role: 'img', 'aria-label': label, title: label})}
      className={cn('inline-flex h-10 items-end gap-2', tone)}
    >
      {BARS.map((height, at) => (
        <span
          key={height}
          className={cn('w-3', height, at < bars ? 'bg-current' : 'bg-edge')}
        />
      ))}
    </span>
  );
}

export interface ScopeItemProps {
  place: ScopePlace;
  /** Opens its page, as a router's link. */
  render: ComponentProps<typeof Button>['render'];
  onRemove?: () => unknown;
}

/**
 * One place a task changes, as a goal's line: how much could break, its
 * number, the folder or file, and two lines of the app it is in and what
 * changes there. The rest is on its page.
 */
export function ScopeItem({place, render, onRemove}: ScopeItemProps) {
  const {number, scope, module, changes, impact} = place;
  // It fades in when it comes, but not with its list's first show.
  const entering = useEntering();
  return (
    <div
      className={cn(
        'group relative flex items-start py-4 transition duration-180 hover:bg-hover',
        entering && 'starting:opacity-0 motion-safe:starting:translate-y-2',
      )}
    >
      <span className={cn(MARK_COLUMN, 'relative z-1 h-20 items-center')}>
        <ImpactMark impact={impact} />
      </span>
      <span className={cn(NUMBER_COLUMN, 'leading-20 text-faint')}>
        S{number}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <Button
          render={render}
          className="cursor-default text-left font-mono text-small leading-20 wrap-anywhere text-fg outline-none select-text after:absolute after:inset-0 focus-visible:after:outline-1 focus-visible:after:outline-accent-ink"
        >
          {module}
        </Button>
        {/* The tasks tagged in it are links of their own, over the line's. */}
        <span className="line-clamp-2 text-small text-faint select-text [&_a]:relative [&_a]:z-1">
          <span className="font-mono text-muted">{scope}</span>
          {' · '}
          <TaggedText text={changes} />
        </span>
      </span>
      {onRemove && (
        <span className="flex h-20 items-center pl-20">
          <RowActions name={`S${number}`} onRemove={onRemove} />
        </span>
      )}
    </div>
  );
}

/** What a task doesn't do, under its places and in line with them. */
export function LeftOut({children}: {children: ReactNode}) {
  return (
    <div className="flex items-start py-4">
      <span className="w-88 shrink-0 text-small leading-20 text-faint">
        Left out
      </span>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}
