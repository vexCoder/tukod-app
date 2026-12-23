import {describe, expect, it} from 'vite-plus/test';
import type {FeedItem} from '@/utils/session-feed/feed';
import {withAnswers, withoutAsks} from './asks';
import {question} from '../../testing/records';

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

describe('withAnswers', () => {
  const asked = (number: number, taskId: string | null = 'task-1') => ({
    kind: 'note' as const,
    id: `n${number}`,
    tone: 'needs-you' as const,
    text: `Asked Q${number}`,
    at: AT,
    shows: {
      kind: 'asked' as const,
      taskId,
      number,
      question: 'Where?',
      answer: null,
    },
  });
  const activity = (...items: Array<ReturnType<typeof asked>>): FeedItem => ({
    kind: 'activity',
    id: 'a1',
    items,
  });
  const answered = question({
    number: 1,
    options: [{label: 'Here', description: null}],
    chosenOptions: [0],
    customAnswer: 'for now',
    answeredAt: AT,
  });
  const open = question({number: 2});

  it('gives each the answer it has now, quietly', () => {
    const line = asked(1);

    expect(
      withAnswers([activity(line, asked(2))], {
        questions: [answered, open],
        waiting: [],
      }),
    ).toEqual([
      activity(
        {
          ...line,
          tone: 'quiet',
          shows: {...line.shows, answer: 'Here, for now'},
        } as never,
        asked(2),
      ),
    ]);
  });

  it('leaves out those that wait over the thread or were taken back, and an activity left with nothing', () => {
    expect(
      withAnswers([activity(asked(2)), activity(asked(3))], {
        questions: [answered, open],
        waiting: [open],
      }),
    ).toEqual([]);
  });

  it('leaves one on another task as its log tells it', () => {
    const elsewhere = activity(asked(1, 'task-2'));

    expect(
      withAnswers([elsewhere], {questions: [answered], waiting: []}),
    ).toEqual([elsewhere]);
  });
});
