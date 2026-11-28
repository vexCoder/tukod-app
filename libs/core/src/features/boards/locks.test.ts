import {describe, expect, it} from 'vite-plus/test';
import {Locks} from './locks';

/** Work that waits until `finish` is called, noting when it starts and ends. */
function work(name: string, log: string[]) {
  let finish!: () => void;
  const done = new Promise<void>(resolve => {
    finish = resolve;
  });
  return {
    run: async () => {
      log.push(`start ${name}`);
      await done;
      log.push(`end ${name}`);
      return name;
    },
    finish,
  };
}

const tick = () => new Promise(resolve => setTimeout(resolve, 0));

describe('Locks', () => {
  it('runs the work under one key one at a time, in the order asked', async () => {
    const locks = new Locks();
    const log: string[] = [];
    const a = work('a', log);
    const b = work('b', log);
    const c = work('c', log);

    const results = [
      locks.run('w1', a.run),
      locks.run('w1', b.run),
      locks.run('w1', c.run),
    ];
    await tick();
    expect(log).toEqual(['start a']);
    c.finish();
    b.finish();
    a.finish();

    expect(await Promise.all(results)).toEqual(['a', 'b', 'c']);
    expect(log).toEqual([
      'start a',
      'end a',
      'start b',
      'end b',
      'start c',
      'end c',
    ]);
  });

  it('runs work under different keys at once', async () => {
    const locks = new Locks();
    const log: string[] = [];
    const a = work('a', log);
    const b = work('b', log);

    const both = [locks.run('w1', a.run), locks.run('w2', b.run)];
    await tick();

    expect(log).toEqual(['start a', 'start b']);
    a.finish();
    b.finish();
    await Promise.all(both);
  });

  it('gives a failure to its own caller, and runs what waits behind it', async () => {
    const locks = new Locks();
    const failing = locks.run('w1', () => Promise.reject(new Error('boom')));
    const next = locks.run('w1', () => Promise.resolve('next'));

    await expect(failing).rejects.toThrowError('boom');
    expect(await next).toBe('next');
  });
});
