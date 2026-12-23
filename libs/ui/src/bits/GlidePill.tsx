// From React Bits' Glide Select (reactbits.dev, MIT): its highlight, on its
// own, so a menu keeps its own rows, heads and keys.
import {useEffect, useRef} from 'react';
import {prefersReducedMotion} from '../utils/motion';

export interface GlidePillProps {
  /** What in the menu takes the highlight, as a selector. */
  rows: string;
}

/**
 * A menu's highlight, gliding to the row under the pointer or with the
 * focus. It goes first in the menu, which must be `relative` or fixed, and
 * `isolate`, so the rows lie over it.
 */
export default function GlidePill({rows}: GlidePillProps) {
  const pill = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const at = pill.current;
    const menu = at?.parentElement;
    if (!at || !menu) return;
    let row: HTMLElement | null = null;

    const place = (glide: boolean) => {
      if (!row?.isConnected || !row.checkVisibility()) {
        row = null;
        at.style.opacity = '0';
        return;
      }
      const box = row.getBoundingClientRect();
      const within = menu.getBoundingClientRect();
      // A row half scrolled out of a list is lit only where it shows.
      const list = row.parentElement!.getBoundingClientRect();
      const top = Math.max(box.top, list.top);
      const bottom = Math.min(box.bottom, list.bottom);
      const jump = !glide || at.style.opacity !== '1' || prefersReducedMotion();
      at.style.transitionDuration = jump ? '0ms' : '';
      at.style.translate = `0 ${top - within.top - menu.clientTop}px`;
      at.style.height = `${Math.max(0, bottom - top)}px`;
      at.style.left = `${box.left - within.left - menu.clientLeft}px`;
      at.style.width = `${box.width}px`;
      at.style.opacity = '1';
    };
    const goTo = (event: Event) => {
      const next = (event.target as Element).closest<HTMLElement>(rows);
      if (!next || next === row || !menu.contains(next)) return;
      row = next;
      place(true);
    };
    const follow = () => place(false);
    menu.addEventListener('pointerover', goTo);
    menu.addEventListener('focusin', goTo);
    menu.addEventListener('scroll', follow, true);
    // Closed and opened again, it starts at the row then focused.
    menu.addEventListener('toggle', follow);
    return () => {
      menu.removeEventListener('pointerover', goTo);
      menu.removeEventListener('focusin', goTo);
      menu.removeEventListener('scroll', follow, true);
      menu.removeEventListener('toggle', follow);
    };
  }, [rows]);

  return (
    <span
      ref={pill}
      aria-hidden
      data-pill
      style={{opacity: 0}}
      className="pointer-events-none absolute top-0 -z-10 bg-hover transition-[translate,height] duration-180 ease-out"
    />
  );
}
