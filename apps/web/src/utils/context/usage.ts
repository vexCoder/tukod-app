import type {SessionEvent} from '@/lib/api';

/** How full a session's window is, as its agent last said while it worked. */
export interface Usage {
  used: number;
  size: number;
}

/**
 * The window's latest total, from the last usage update in a session's log,
 * or null while its agent has said none.
 */
export function usageOf(events: readonly SessionEvent[]): Usage | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.type !== 'usage') continue;
    const data = event.data as {used?: unknown; size?: unknown};
    if (typeof data.used === 'number' && typeof data.size === 'number') {
      return {used: data.used, size: data.size};
    }
  }
  return null;
}
