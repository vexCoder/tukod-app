// What a cancelled task shows of its agents: their agents are
// stopped, so what they asked to run and never heard back on is no longer
// theirs to ask.
import {type FeedItem, feedOf} from '@/utils/session-feed/feed';
import {shownFeed} from '@/utils/session-feed/runs';
import type {ActivityEntry} from './activity';

/**
 * The feed without its asks to run that were never answered. An activity
 * left with nothing else goes too.
 */
export function withoutAsks(items: readonly FeedItem[]): FeedItem[] {
  return items.flatMap((item): FeedItem[] => {
    if (item.kind !== 'activity') return [item];
    const kept = item.items.filter(
      one => !(one.kind === 'permission' && one.answer === null),
    );
    return kept.length === 0 ? [] : [{...item, items: kept}];
  });
}

/**
 * An agent's stretch as its page draws it. Once the task can only be read,
 * what a stopped agent asked to run and never heard back on isn't shown.
 */
export function stretchOf(
  {events, draft}: Extract<ActivityEntry, {kind: 'agent'}>,
  readOnly: boolean,
): FeedItem[] {
  const items = feedOf(events, draft);
  return shownFeed(readOnly ? withoutAsks(items) : items);
}
