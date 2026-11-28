/**
 * Turns a listener API, like SessionService.watch, into what a tRPC
 * subscription yields. Values come out in the order they arrive. It stops
 * listening when `signal` aborts or the reader stops.
 */
export async function* listen<T>(
  subscribe: (listener: (value: T) => void) => () => void,
  signal: AbortSignal,
): AsyncGenerator<T, void, undefined> {
  const queue: T[] = [];
  let wake: (() => void) | null = null;
  const unsubscribe = subscribe(value => {
    queue.push(value);
    wake?.();
  });
  const aborted = () => wake?.();
  signal.addEventListener('abort', aborted);
  try {
    while (!signal.aborted) {
      if (queue.length === 0) {
        await new Promise<void>(resolve => {
          wake = resolve;
        });
        wake = null;
      }
      while (queue.length > 0 && !signal.aborted) yield queue.shift() as T;
    }
  } finally {
    signal.removeEventListener('abort', aborted);
    unsubscribe();
  }
}
