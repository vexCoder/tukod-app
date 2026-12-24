import {describe, expect, it} from 'vite-plus/test';
import {above, newsIn} from './news';
import type {Row} from './rows';

const row = (id: string, news = true): Row => ({
  id,
  in: ['comments'],
  now: false,
  news,
  of: {
    kind: 'said',
    id,
    author: 'You',
    mine: true,
    text: id,
    at: new Date('2026-11-30T14:04:00'),
  },
});

const rows = [row('c3'), row('tool', false), row('c1')];

describe('newsIn', () => {
  it('has what was said and what happened, not what an agent did between', () => {
    expect(newsIn(rows)).toEqual(['c3', 'c1']);
  });
});

describe('above', () => {
  it('is the rows on top of the one being read', () => {
    expect(above(rows, 'c1').map(r => r.id)).toEqual(['c3', 'tool']);
    expect(above(rows, 'c3')).toEqual([]);
  });

  it('is none at the top, or when that row is gone', () => {
    expect(above(rows, null)).toEqual([]);
    expect(above(rows, 'c9')).toEqual([]);
  });
});
