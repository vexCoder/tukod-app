import {clsx, type ClassValue} from 'clsx';
import {twMerge} from 'tailwind-merge';

/**
 * Tailwind classes joined into one string: falsy ones left out, and where
 * two set the same thing, like `p-2` and `p-4`, the later one kept.
 */
export function cn(...classes: ClassValue[]): string {
  return twMerge(clsx(classes));
}
