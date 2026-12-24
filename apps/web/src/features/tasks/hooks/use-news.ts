import {type RefObject, useEffect, useRef, useState} from 'react';
import {above, newsIn} from '../utils/task/news';
import type {Row} from '../utils/task/rows';

/**
 * The row at the top of what shows of the page, of those drawn in `list`;
 * `null` while the top of the list shows.
 */
function rowAtTop(list: HTMLElement, page: HTMLElement): string | null {
  const {top} = page.getBoundingClientRect();
  if (list.getBoundingClientRect().top >= top) return null;
  for (const row of list.querySelectorAll<HTMLElement>('[data-row]')) {
    if (row.getBoundingClientRect().bottom > top) return row.dataset['row']!;
  }
  return null;
}

/**
 * How much came on top of the rows drawn in `list` while its reader is
 * further down. What they scroll up to is no longer new. The browser keeps
 * what they read where it is as the page grows above it (scroll anchoring).
 */
export function useNews(
  list: RefObject<HTMLElement | null>,
  rows: readonly Row[],
): number {
  const [reading, setReading] = useState<string | null>(null);
  const seen = useRef<Set<string>>(new Set());
  const [count, setCount] = useState(0);

  useEffect(() => {
    const page = list.current?.closest('main');
    if (!page) return undefined;
    const look = () => {
      if (list.current) setReading(rowAtTop(list.current, page));
    };
    look();
    page.addEventListener('scroll', look, {passive: true});
    return () => page.removeEventListener('scroll', look);
  }, [list]);

  useEffect(() => {
    const over = above(rows, reading);
    for (const id of newsIn(rows.slice(over.length))) seen.current.add(id);
    setCount(newsIn(over).filter(id => !seen.current.has(id)).length);
  }, [rows, reading]);

  return count;
}
