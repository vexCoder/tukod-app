import type {ComponentProps} from 'react';
import {cn} from '../../utils/cn';

export interface KeyProps extends ComponentProps<'kbd'> {
  /** The key, like `Esc` or `Enter`. */
  children: string;
}

/** A key, faint and mono, on a button or in a hint. */
export function Key({children, className, ...props}: KeyProps) {
  return (
    <kbd
      {...props}
      className={cn('font-mono text-caption text-faint', className)}
    >
      {children}
    </kbd>
  );
}
