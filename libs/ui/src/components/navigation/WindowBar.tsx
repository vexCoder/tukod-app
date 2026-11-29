import {Button} from '@ui-sdk/react/button';
import {ArrowLeft} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Count} from '../marks/Count';

/** Drags the window, as a frameless window's title bar does. */
const DRAG = '[-webkit-app-region:drag]';
/** What is pressed in it, instead of dragging. */
const NO_DRAG = '[-webkit-app-region:no-drag]';

export interface WindowBarProps {
  /** At its start: a board's filters, a list's title, or the way back. */
  children?: ReactNode;
  /** Its cells at the end: Start or +, the chat's toggle, then the window's own. */
  cells: ReactNode;
  className?: string;
}

/** The bar along the top of the window, 36 high. Its empty parts drag the window. */
export function WindowBar({children, cells, className}: WindowBarProps) {
  return (
    <header
      className={cn(
        'flex h-bar shrink-0 items-center border-b border-line select-none',
        DRAG,
        className,
      )}
    >
      <div className="flex min-w-0 flex-1 items-center gap-8 pr-4 pl-14">
        <div className={cn('flex min-w-0 items-center gap-8', NO_DRAG)}>
          {children}
        </div>
      </div>
      <div className={cn('flex shrink-0', NO_DRAG)}>{cells}</div>
    </header>
  );
}

export interface PageTitleProps {
  title: string;
  /** How many there are, faint after the title. */
  count?: number;
  /** After it, like a list's filters. */
  children?: ReactNode;
}

/** A list's title in the window bar, with its count and filters. */
export function PageTitle({title, count, children}: PageTitleProps) {
  return (
    <div className="flex items-center gap-10 pl-2">
      <h1 className="text-body font-semibold text-fg">{title}</h1>
      {count !== undefined && (
        <Count value={count} className="text-small text-faint" />
      )}
      {children}
    </div>
  );
}

export interface BackButtonProps {
  /** Where it goes back to, like `Board`. */
  to: string;
  onClick?: () => unknown;
  /** Goes back as another element, like a router's link. */
  render?: ComponentProps<typeof Button>['render'];
}

/** The way back from a full page, like a work item's to its board. */
export function BackButton({to, onClick, render}: BackButtonProps) {
  return (
    <Button
      onClick={onClick}
      render={render}
      aria-label={`Back to ${to}`}
      className="-ml-14 flex h-bar cursor-default items-center gap-6 pr-8 text-small text-muted outline-none hover:text-fg-soft focus-visible:text-fg"
    >
      <span className="flex h-bar w-40 items-center justify-center">
        <Icon icon={ArrowLeft} size={16} />
      </span>
      {to}
    </Button>
  );
}
