import {useSyncExternalStore} from 'react';

const QUERY = '(prefers-reduced-motion: reduce)';

function subscribe(changed: () => void): () => void {
  const media = window.matchMedia(QUERY);
  media.addEventListener('change', changed);
  return () => media.removeEventListener('change', changed);
}

const reduced = () => window.matchMedia(QUERY).matches;

/** Whether the system asks for reduced motion, as Windows' Animation effects say. */
export function useSystemReducedMotion(): boolean {
  return useSyncExternalStore(subscribe, reduced, () => false);
}
