// What a task's page shows of what its agents ask, beyond what their logs
// say: what a stopped one asked to run is no longer its to ask, and a
// question has the answer it has now, changed or given elsewhere.
import type {Question} from '@/lib/api';
import {type FeedItem, feedOf} from '@/utils/session-feed/feed';
import {shownFeed} from '@/utils/session-feed/runs';
import type {ActivityEntry} from './activity';
import {saidOf} from './questions';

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

/** What is so of the task now, whatever its agents' logs say. */
export interface AsksNow {
  /** The task can only be read: its agents are stopped. */
  readOnly: boolean;
  questions: readonly Question[];
  /** Those shown to answer over the thread, so not in it too. */
  waiting: readonly Question[];
}

/**
 * The feed with each question's answer as it is now, without those that wait
 * over the thread or that were taken back. An activity left with nothing
 * else goes too.
 */
export function withAnswers(
  items: readonly FeedItem[],
  {questions, waiting}: Pick<AsksNow, 'questions' | 'waiting'>,
): FeedItem[] {
  return items.flatMap((item): FeedItem[] => {
    if (item.kind !== 'activity') return [item];
    const kept = item.items.flatMap((one): typeof item.items => {
      if (one.kind !== 'note' || one.shows?.kind !== 'asked') return [one];
      const {shows} = one;
      const question = questions.find(q => q.number === shows.number);
      // One on another task isn't the page's to know.
      if (shows.taskId !== null && shows.taskId !== questions[0]?.taskId) {
        return [one];
      }
      if (question === undefined || waiting.includes(question)) return [];
      if (question.answeredAt === null) return [one];
      return [
        {...one, tone: 'quiet', shows: {...shows, answer: saidOf(question)}},
      ];
    });
    return kept.length === 0 ? [] : [{...item, items: kept}];
  });
}

/**
 * An agent's stretch as its page draws it. Once the task can only be read,
 * what a stopped agent asked to run and never heard back on isn't shown.
 */
export function stretchOf(
  {events, draft}: Extract<ActivityEntry, {kind: 'agent'}>,
  now: AsksNow,
): FeedItem[] {
  const items = withAnswers(feedOf(events, draft), now);
  return shownFeed(now.readOnly ? withoutAsks(items) : items);
}
