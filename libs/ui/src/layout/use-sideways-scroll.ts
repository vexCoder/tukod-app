import {type RefObject, useEffect} from 'react';

/** What a press on it is for, and never pulls the page along. */
const OWN_PRESS = 'li, a, button, input, textarea, select';

/** How far a press moves before it pulls the page, so that a click stays one. */
const PULL_AFTER = 3;

/** Whether a press is on the area's own scrollbars. */
function onScrollbar(area: HTMLElement, event: PointerEvent): boolean {
  const box = area.getBoundingClientRect();
  return (
    event.clientX >= box.left + area.clientWidth ||
    event.clientY >= box.top + area.clientHeight
  );
}

/**
 * Scrolls an area sideways with the plain wheel while there is nothing to
 * scroll up or down, and by dragging any part of it that has no use for a
 * press, like the room between a board's cards. Shift and the wheel scroll it
 * sideways always, as the browser has it.
 */
export function useSidewaysScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const area = ref.current;
    if (!area) return;
    let from: {x: number; y: number; left: number; top: number} | null = null;
    let pulling = false;

    const wheel = (event: WheelEvent) => {
      const tall = area.scrollHeight > area.clientHeight;
      if (tall || event.shiftKey || event.ctrlKey || event.deltaX !== 0) return;
      if (area.scrollWidth <= area.clientWidth) return;
      event.preventDefault();
      area.scrollLeft += event.deltaY;
    };
    const down = (event: PointerEvent) => {
      if (event.button !== 0 || event.pointerType !== 'mouse') return;
      if ((event.target as Element).closest(OWN_PRESS)) return;
      if (onScrollbar(area, event)) return;
      from = {
        x: event.clientX,
        y: event.clientY,
        left: area.scrollLeft,
        top: area.scrollTop,
      };
    };
    const move = (event: PointerEvent) => {
      if (!from) return;
      const x = event.clientX - from.x;
      const y = event.clientY - from.y;
      if (!pulling && Math.hypot(x, y) < PULL_AFTER) return;
      pulling = true;
      area.dataset.pulling = '';
      area.scrollLeft = from.left - x;
      area.scrollTop = from.top - y;
    };
    const up = () => {
      from = null;
      pulling = false;
      delete area.dataset.pulling;
    };

    // Not passive, so that the wheel can be taken over.
    area.addEventListener('wheel', wheel, {passive: false});
    area.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    return () => {
      area.removeEventListener('wheel', wheel);
      area.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
    };
  }, [ref]);
}
