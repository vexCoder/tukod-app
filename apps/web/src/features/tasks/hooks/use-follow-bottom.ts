import {type RefObject, useEffect} from 'react';

/** How near the bottom still counts as at it, in pixels. */
const NEAR = 24;

/**
 * Keeps the page scrolled to its end as what is in `ref` grows, but only
 * once the person has scrolled to the end: the page opens at its top, and
 * scrolled up, it stays put.
 */
export function useFollowBottom(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const content = ref.current;
    const page = content?.closest('main');
    if (!content || !page) return undefined;
    const atEnd = () =>
      page.scrollHeight - page.scrollTop - page.clientHeight < NEAR;
    let following = false;
    const onScroll = () => {
      following = page.scrollTop > 0 && atEnd();
    };
    page.addEventListener('scroll', onScroll, {passive: true});
    const grows = new ResizeObserver(() => {
      if (following) page.scrollTop = page.scrollHeight;
    });
    grows.observe(content);
    return () => {
      page.removeEventListener('scroll', onScroll);
      grows.disconnect();
    };
  }, [ref]);
}
