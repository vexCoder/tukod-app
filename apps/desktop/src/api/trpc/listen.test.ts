import {describe, expect, it} from 'vite-plus/test';
import {listen} from './listen';

/** A source like SessionService.watch: push to it, see who listens. */
function source() {
  const listeners = new Set<(value: number) => void>();
  return {
    push: (value: number) => listeners.forEach(listener => listener(value)),
    subscribe: (listener: (value: number) => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    count: () => listeners.size,
  };
}

describe('listen', () => {
  it('yields each value as it comes, in order, until aborted', async () => {
    const values = source();
    const abort = new AbortController();
    const seen: number[] = [];

    const done = (async () => {
      for await (const value of listen(values.subscribe, abort.signal)) {
        seen.push(value);
        if (seen.length === 3) abort.abort();
      }
    })();
    await Promise.resolve();
    values.push(1);
    values.push(2);
    await new Promise(resolve => setTimeout(resolve, 0));
    values.push(3);
    await done;

    expect(seen).toEqual([1, 2, 3]);
    expect(values.count()).toBe(0);
  });

  it('stops listening when the caller stops reading', async () => {
    const values = source();
    const iterator = listen(values.subscribe, new AbortController().signal);

    const first = iterator.next();
    values.push(7);
    expect(await first).toEqual({value: 7, done: false});
    await iterator.return(undefined);

    expect(values.count()).toBe(0);
  });
});
