import {type RefObject, useEffect, useRef, useState} from 'react';
import {above, thingsIn} from '../utils/task/news';
import type {Step} from '../utils/task/steps';

/**
 * The step at the top of what shows of the page, of those drawn in `list`;
 * `null` while the top of the list shows.
 */
function stepAtTop(list: HTMLElement, page: HTMLElement): string | null {
  const {top} = page.getBoundingClientRect();
  if (list.getBoundingClientRect().top >= top) return null;
  for (const step of list.querySelectorAll<HTMLElement>('[data-step]')) {
    if (step.getBoundingClientRect().bottom > top) return step.dataset['step']!;
  }
  return null;
}

/**
 * How much came on top of the steps drawn in `list` while its reader is
 * further down. What they scroll up to is no longer new. The browser keeps
 * what they read where it is as the page grows above it (scroll anchoring).
 */
export function useNews(
  list: RefObject<HTMLElement | null>,
  steps: readonly Step[],
): number {
  const [reading, setReading] = useState<string | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const [count, setCount] = useState(0);

  useEffect(() => {
    const page = list.current?.closest('main');
    if (!page) return undefined;
    const look = () => {
      if (list.current) setReading(stepAtTop(list.current, page));
    };
    look();
    page.addEventListener('scroll', look, {passive: true});
    return () => page.removeEventListener('scroll', look);
  }, [list]);

  useEffect(() => {
    const over = above(steps, reading);
    for (const id of thingsIn(steps.slice(over.length))) seen.current.add(id);
    setCount(thingsIn(over).filter(id => !seen.current.has(id)).length);
  }, [steps, reading]);

  return count;
}
