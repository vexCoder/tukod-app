import {Button} from '@ui-sdk/react/button';
import {ArrowRight, type LucideIcon, Plus} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';
import ClickSpark from '../../bits/ClickSpark';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';

/**
 * go: the main one in an editor, like Save, in the accent, an arrow after.
 * add: adds something, like Add goal, faint with a + before.
 * link: goes somewhere onward, like All 23 facts, muted with an arrow after.
 * underline: another way out in a dialog's footer, like Cancel it instead,
 * small and muted over a faint line, with no mark.
 */
export type TextActionKind = 'go' | 'add' | 'link' | 'underline';

const LOOK: Record<
  TextActionKind,
  {icon: LucideIcon | null; text: string; size: 12 | 14; after: boolean}
> = {
  go: {
    icon: ArrowRight,
    text: 'font-semibold text-accent hover:border-accent',
    size: 14,
    after: true,
  },
  add: {
    icon: Plus,
    text: 'text-faint hover:border-muted hover:text-muted',
    size: 12,
    after: false,
  },
  link: {
    icon: ArrowRight,
    text: 'text-muted hover:border-fg-soft hover:text-fg-soft',
    size: 12,
    after: true,
  },
  underline: {
    icon: null,
    text: 'border-faint text-small text-muted hover:border-muted hover:text-fg-soft',
    size: 12,
    after: false,
  },
};

export interface TextActionProps {
  children: ReactNode;
  kind?: TextActionKind;
  /** Another mark in place of the kind's, before its words, like a folder for Choose…. */
  icon?: LucideIcon;
  type?: 'button' | 'submit';
  disabled?: boolean;
  /** Return a Promise to keep it pending, ignoring presses, until it settles. */
  onClick?: () => unknown;
  /** Renders it as another element, like a router's link, keeping its look. */
  render?: ComponentProps<typeof Button>['render'];
  /** Sparks when pressed, as a main action does (React Bits' Click Spark). */
  spark?: boolean;
  className?: string;
}

/** An action written as text, underlined while hovered. */
export function TextAction({
  children,
  kind = 'go',
  icon: own,
  type = 'button',
  disabled,
  onClick,
  render,
  spark,
  className,
}: TextActionProps) {
  const {icon, text, size} = LOOK[kind];
  // The kind's own arrow leads onward, after; another mark names what it does, before.
  const after = LOOK[kind].after && !own;
  const glyph = own ?? icon;
  const mark = glyph && (
    <Icon
      icon={glyph}
      size={own ? 14 : size}
      className={cn(
        'transition-transform duration-120',
        glyph === ArrowRight && 'motion-safe:group-hover:translate-x-2',
      )}
    />
  );
  return (
    <Button
      type={type}
      disabled={disabled}
      onClick={onClick}
      render={render}
      className={cn(
        'group inline-flex cursor-default items-center gap-6 border-b border-transparent pb-1 text-body outline-none transition-colors duration-120',
        'focus-visible:outline-1 focus-visible:outline-accent data-disabled:opacity-40 data-pending:opacity-70',
        text,
        spark && 'relative',
        className,
      )}
    >
      {spark && <ClickSpark />}
      {!after && mark}
      {children}
      {after && mark}
    </Button>
  );
}
