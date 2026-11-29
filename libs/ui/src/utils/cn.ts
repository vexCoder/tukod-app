import {clsx, type ClassValue} from 'clsx';
import {extendTailwindMerge} from 'tailwind-merge';

/**
 * Our type scale, from styles.css. Without it, `text-small` reads as a text
 * colour, and a colour after it, like `text-muted`, would drop the size.
 */
const TEXT = [
  'caption',
  'small',
  'body',
  'message',
  'heading',
  'title',
  'display',
];

const merge = extendTailwindMerge({extend: {theme: {text: TEXT}}});

/**
 * Tailwind classes joined into one string: falsy ones left out, and where
 * two set the same thing, like `p-2` and `p-4`, the later one kept.
 */
export function cn(...classes: ClassValue[]): string {
  return merge(clsx(classes));
}
