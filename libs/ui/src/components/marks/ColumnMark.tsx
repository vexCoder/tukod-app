import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';

/** A column's colour, by the backend's names. */
export type ColumnColor =
  | 'gray'
  | 'red'
  | 'orange'
  | 'amber'
  | 'green'
  | 'teal'
  | 'blue'
  | 'indigo'
  | 'purple'
  | 'pink';

/** The palette, in the order the person picks from. */
export const COLUMN_COLORS: readonly ColumnColor[] = [
  'gray',
  'red',
  'orange',
  'amber',
  'green',
  'teal',
  'blue',
  'indigo',
  'purple',
  'pink',
];

// Whole class names, so Tailwind finds them.
const FILL: Record<ColumnColor, string> = {
  gray: 'bg-hue-gray',
  red: 'bg-hue-red',
  orange: 'bg-hue-orange',
  amber: 'bg-hue-amber',
  green: 'bg-hue-green',
  teal: 'bg-hue-teal',
  blue: 'bg-hue-blue',
  indigo: 'bg-hue-indigo',
  purple: 'bg-hue-purple',
  pink: 'bg-hue-pink',
};

const SIDE = {6: 'size-6', 8: 'size-8', 16: 'size-16'};

export interface ColumnMarkProps {
  color: ColumnColor;
  /** Beside the mark, like the column's name. Without one, the mark is named by its colour. */
  children?: ReactNode;
  /** The square's side: 8, 6 in a line of text, or 16 for a swatch. */
  size?: 6 | 8 | 16;
  /** Only a look, like a swatch inside a button already named by its colour. */
  decorative?: boolean;
  className?: string;
}

/** A column's colour as an 8px square, with what it marks beside it. */
export function ColumnMark({
  color,
  children,
  size = 8,
  decorative,
  className,
}: ColumnMarkProps) {
  const named = children === undefined && !decorative;
  const mark = (
    <span
      data-color={color}
      className={cn(
        SIDE[size],
        'shrink-0 transition-colors duration-180',
        FILL[color],
      )}
      {...(named ? {role: 'img', 'aria-label': color} : {'aria-hidden': true})}
    />
  );
  if (children === undefined) return mark;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-6 text-small text-muted',
        className,
      )}
    >
      {mark}
      {children}
    </span>
  );
}
