import {describe, expect, it, vi} from 'vite-plus/test';
import {BoardEvents} from './board-events';

describe('BoardEvents', () => {
  it('tells every watcher which task changed, each time one does', () => {
    const events = new BoardEvents();
    const one = vi.fn<(taskId: string) => void>();
    const two = vi.fn<(taskId: string) => void>();
    events.watch(one);
    events.watch(two);

    events.changed('t1');
    events.changed('t2');
    events.changed('t1');

    for (const watcher of [one, two]) {
      expect(watcher.mock.calls).toEqual([['t1'], ['t2'], ['t1']]);
    }
  });

  it('stops telling a watcher once it is stopped, and the rest still hear', () => {
    const events = new BoardEvents();
    const one = vi.fn<(taskId: string) => void>();
    const two = vi.fn<(taskId: string) => void>();
    const stop = events.watch(one);
    events.watch(two);

    stop();
    events.changed('t1');

    expect(one).not.toHaveBeenCalled();
    expect(two.mock.calls).toEqual([['t1']]);
  });

  it('tells only who watched when the change came, though a watcher starts or stops another as it is told', () => {
    const events = new BoardEvents();
    const later = vi.fn<(taskId: string) => void>();
    const added = vi.fn<(taskId: string) => void>();
    const stop = events.watch(() => {
      stop();
      stopLater();
      events.watch(added);
    });
    const stopLater = events.watch(later);

    events.changed('t1');
    expect(later.mock.calls).toEqual([['t1']]);
    expect(added).not.toHaveBeenCalled();
    events.changed('t2');

    expect(later.mock.calls).toEqual([['t1']]);
    expect(added.mock.calls).toEqual([['t2']]);
  });

  it('tells nobody when nobody watches, and minds no stray stop', () => {
    const events = new BoardEvents();
    const watcher = vi.fn<(taskId: string) => void>();
    const stop = events.watch(watcher);
    stop();
    stop();

    expect(() => events.changed('t1')).not.toThrow();
    expect(watcher).not.toHaveBeenCalled();
  });
});
