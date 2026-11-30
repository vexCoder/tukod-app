import {describe, expect, it} from 'vite-plus/test';
import type {ActivityItem, FeedItem} from './feed';
import {runsOf, shownFeed} from './runs';

const AT = new Date('2026-11-30T14:00:00Z');

const call = (
  id: string,
  target: string,
  status: 'running' | 'done' | 'failed' = 'done',
): ActivityItem => ({
  kind: 'tool',
  id,
  tool: 'other',
  verb: '',
  target,
  status,
  output: '',
  at: AT,
});

const end = (id: string, stopped: boolean): ActivityItem => ({
  kind: 'end',
  id,
  stopped,
  ms: 4000,
  tools: 1,
  at: AT,
});

describe('runsOf', () => {
  it('makes calls to the same tool, one after another, one line that counts them', () => {
    const tags = [1, 2, 3].map(n => call(`t${n}`, 'tukod: add_tag'));
    const facts = [4, 5].map(n => call(`t${n}`, 'tukod: set_fact'));

    expect(runsOf([...tags, ...facts])).toEqual([
      {
        kind: 'run',
        id: 'run-t1',
        tool: 'other',
        verb: '',
        target: 'tukod: add_tag',
        calls: tags,
        running: false,
      },
      {
        kind: 'run',
        id: 'run-t4',
        tool: 'other',
        verb: '',
        target: 'tukod: set_fact',
        calls: facts,
        running: false,
      },
    ]);
  });

  it('leaves a lone call, and calls to other tools, as they are', () => {
    const read = call('t1', 'a.ts');
    const tag = call('t2', 'tukod: add_tag');
    const other = call('t3', 'b.ts');

    expect(runsOf([read, tag, other])).toEqual([read, tag, other]);
  });

  it('shows a failed call on its own, after the run it broke, which counts only those that worked', () => {
    const one = call('t1', 'tukod: add_tag');
    const broke = call('t2', 'tukod: add_tag', 'failed');
    const two = call('t3', 'tukod: add_tag');

    expect(runsOf([one, broke, two])).toEqual([
      expect.objectContaining({kind: 'run', calls: [one, two]}),
      broke,
    ]);
  });

  it('is running while one of its calls still runs', () => {
    const lines = runsOf([
      call('t1', 'tukod: add_tag'),
      call('t2', 'tukod: add_tag', 'running'),
    ]);

    expect(lines).toEqual([expect.objectContaining({running: true})]);
  });
});

describe('shownFeed', () => {
  it('leaves out a turn that ended as it should, keeping one that was stopped', () => {
    const tag = call('t1', 'tukod: add_tag');
    const feed: FeedItem[] = [
      {kind: 'activity', id: 'a1', items: [tag, end('e1', false)]},
      {kind: 'activity', id: 'a2', items: [end('e2', false)]},
      {kind: 'activity', id: 'a3', items: [end('e3', true)]},
    ];

    expect(shownFeed(feed)).toEqual([
      {kind: 'activity', id: 'a1', items: [tag]},
      {kind: 'activity', id: 'a3', items: [end('e3', true)]},
    ]);
  });
});
