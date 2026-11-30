import {describe, expect, it} from 'vite-plus/test';
import type {FeedItem} from '@/utils/session-feed/feed';
import {withoutAsks} from './asks';

const AT = new Date('2026-11-30T14:00:00Z');

const ask = (id: string, answer: 'allow' | 'reject' | null) => ({
  kind: 'permission' as const,
  id,
  toolCallId: `call-${id}`,
  title: 'pnpm db:migrate',
  answer,
  at: AT,
});
const thought = (id: string) => ({
  kind: 'thought' as const,
  id,
  text: 'Checking the schema',
  ms: 400,
  at: AT,
});

describe('withoutAsks', () => {
  it('leaves out an ask to run that was never answered', () => {
    const feed: FeedItem[] = [
      {kind: 'activity', id: 'a1', items: [thought('t1'), ask('p1', null)]},
    ];

    expect(withoutAsks(feed)).toEqual([
      {kind: 'activity', id: 'a1', items: [thought('t1')]},
    ]);
  });

  it('keeps an ask that was answered', () => {
    const feed: FeedItem[] = [
      {kind: 'activity', id: 'a1', items: [ask('p1', 'allow')]},
    ];

    expect(withoutAsks(feed)).toEqual(feed);
  });

  it('leaves out an activity left with nothing, keeping everything else', () => {
    const feed: FeedItem[] = [
      {kind: 'you', id: 'y1', text: 'Use the new table', where: null, at: AT},
      {kind: 'activity', id: 'a1', items: [ask('p1', null)]},
      {kind: 'thinking', id: 'k1', text: '', since: null},
    ];

    expect(withoutAsks(feed)).toEqual([feed[0], feed[2]]);
  });
});
