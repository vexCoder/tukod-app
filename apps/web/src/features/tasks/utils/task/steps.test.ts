import {describe, expect, it} from 'vite-plus/test';
import type {ActivityEntry, StoryEvent} from './activity';
import {stepsOf} from './steps';

const at = new Date('2026-11-30T14:04:00');

const said = (id: string, mine = true): ActivityEntry => ({
  kind: 'said',
  id,
  author: mine ? 'You' : 'Reviewer',
  mine,
  text: id,
  at,
});
const sent = (id: string): ActivityEntry => ({
  kind: 'sent',
  id,
  at,
  to: 'Build',
  text: id,
  fresh: false,
});
const agent = (id: string): ActivityEntry => ({
  kind: 'agent',
  id,
  author: 'Build',
  sessionId: 's1',
  events: [],
  draft: null,
});
const event = (id: string, story: StoryEvent): ActivityEntry => ({
  kind: 'event',
  id,
  at,
  event: story,
});
const moved = (id: string) =>
  event(id, {
    type: 'moved',
    by: 'You',
    from: null,
    to: {name: 'Done', color: null},
  });
const started = (id: string) =>
  event(id, {type: 'item_started', number: 1, title: 'x', agent: 'Build'});

const shape = (entries: ActivityEntry[]) =>
  stepsOf(entries).map(step => step.entries.map(entry => entry.id));

describe('stepsOf', () => {
  it('starts a step at a comment, a workflow’s message and a move, newest first, each in order inside', () => {
    expect(
      shape([
        moved('move'),
        sent('sent'),
        started('started'),
        agent('work'),
        said('comment'),
        agent('answer'),
        started('more'),
      ]),
    ).toEqual([
      ['comment', 'answer', 'more'],
      ['sent', 'started', 'work'],
      ['move'],
    ]);
  });

  it('starts none at what an agent asked for', () => {
    expect(shape([sent('sent'), said('asks', false), agent('work')])).toEqual([
      ['sent', 'asks', 'work'],
    ]);
  });

  it('keeps what happened before any of them as a step of its own', () => {
    expect(shape([agent('work'), said('comment')])).toEqual([
      ['comment'],
      ['work'],
    ]);
    expect(shape([])).toEqual([]);
  });

  it('knows a step by what started it, so it stays the same as more happens in it', () => {
    const [first] = stepsOf([said('comment')]);
    const [later] = stepsOf([said('comment'), agent('answer')]);

    expect(later!.id).toBe(first!.id);
  });
});
