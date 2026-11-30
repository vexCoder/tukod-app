// What a cancelled task's work item shows of its agents: their agents are
// stopped, so what they asked to run and never heard back on is no longer
// theirs to ask.
import type {FeedItem} from '@/utils/session-feed/feed';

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
