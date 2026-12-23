import {describe, expect, it, vi} from 'vite-plus/test';
import {ProjectEvents} from './project-events';

describe('ProjectEvents', () => {
  it('tells each watcher which project changed, until it stops watching', () => {
    const events = new ProjectEvents();
    const one = vi.fn<(id: string) => void>();
    const two = vi.fn<(id: string) => void>();
    const stopOne = events.watch(one);
    events.watch(two);

    events.changed('p1');
    stopOne();
    events.changed('p2');

    expect(one.mock.calls).toEqual([['p1']]);
    expect(two.mock.calls).toEqual([['p1'], ['p2']]);
  });

  it('tells those watching when it changed, even if one stops while told', () => {
    const events = new ProjectEvents();
    const later = vi.fn<(id: string) => void>();
    let stopLater = () => {};
    events.watch(() => stopLater());
    stopLater = events.watch(later);

    events.changed('p1');
    events.changed('p2');

    expect(later.mock.calls).toEqual([['p1']]);
  });
});
