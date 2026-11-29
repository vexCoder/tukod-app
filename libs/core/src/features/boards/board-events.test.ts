import {describe, expect, it, vi} from 'vite-plus/test';
import {BoardEvents} from './board-events';

describe('BoardEvents', () => {
  it("tells each of a task's watchers when its board changes, and no other task's", () => {
    const events = new BoardEvents();
    const one = vi.fn<() => void>();
    const two = vi.fn<() => void>();
    const other = vi.fn<() => void>();
    events.watch('t1', one);
    events.watch('t1', two);
    events.watch('t2', other);

    events.changed('t1');
    events.changed('t1');

    expect(one).toHaveBeenCalledTimes(2);
    expect(two).toHaveBeenCalledTimes(2);
    expect(other).not.toHaveBeenCalled();
  });

  it('stops telling a watcher once it is stopped, and the rest still hear', () => {
    const events = new BoardEvents();
    const one = vi.fn<() => void>();
    const two = vi.fn<() => void>();
    const stop = events.watch('t1', one);
    events.watch('t1', two);

    stop();
    events.changed('t1');

    expect(one).not.toHaveBeenCalled();
    expect(two).toHaveBeenCalledOnce();
  });

  it('tells only who watched when the change came, though a watcher starts or stops another as it is told', () => {
    const events = new BoardEvents();
    const later = vi.fn<() => void>();
    const added = vi.fn<() => void>();
    let starting = true;
    const stop = events.watch('t1', () => {
      stop();
      if (starting) events.watch('t1', added);
      starting = false;
    });
    events.watch('t1', later);

    events.changed('t1');
    expect(added).not.toHaveBeenCalled();
    events.changed('t1');

    expect(later).toHaveBeenCalledTimes(2);
    expect(added).toHaveBeenCalledOnce();
  });

  it('tells a task with no watchers nothing, and minds no stray stop', () => {
    const events = new BoardEvents();
    const stop = events.watch('t1', () => {});
    stop();
    stop();

    expect(() => events.changed('t1')).not.toThrow();
    expect(() => events.changed('nope')).not.toThrow();
  });
});
