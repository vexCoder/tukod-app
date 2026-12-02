import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {logsOf, storyOf} from './story';

const at = (seconds: number) =>
  new Date(Date.UTC(2026, 10, 30, 14, 0, seconds));

function event(
  id: string,
  sessionId: string,
  seq: number,
  seconds: number,
): SessionEvent {
  return {
    id,
    sessionId,
    seq,
    createdAt: at(seconds),
    type: 'message',
    data: {},
    workItemId: 'item-1',
  };
}

describe('storyOf', () => {
  it('puts every session’s events in one log, by when they happened', () => {
    const story = storyOf([
      {
        events: [event('a1', 'own', 1, 1), event('a2', 'own', 2, 5)],
        draft: null,
        status: 'idle',
      },
      {
        events: [event('b1', 'review', 1, 3), event('b2', 'review', 2, 7)],
        draft: null,
        status: 'idle',
      },
    ]);

    expect(story.events.map(e => e.id)).toEqual(['a1', 'b1', 'a2', 'b2']);
  });

  it('puts events of the same moment by session, oldest first, then by their place in it', () => {
    const story = storyOf([
      {
        events: [event('a1', 'own', 1, 4), event('a2', 'own', 2, 4)],
        draft: null,
        status: 'idle',
      },
      {
        events: [event('b2', 'review', 2, 4), event('b1', 'review', 1, 4)],
        draft: null,
        status: 'idle',
      },
    ]);

    expect(story.events.map(e => e.id)).toEqual(['a1', 'a2', 'b1', 'b2']);
  });

  it('streams the text of the session whose agent is on a turn', () => {
    const draft = {
      kind: 'message' as const,
      text: 'Each column',
      messageId: null,
    };
    const story = storyOf([
      {
        events: [],
        draft: {kind: 'thought', text: 'old', messageId: null},
        status: 'idle',
      },
      {events: [], draft, status: 'working'},
      {events: [], draft: null, status: 'idle'},
    ]);

    expect(story.draft).toEqual(draft);
  });

  it('reads each of a work item’s sessions from what its stream told, with what the board says its agent does', () => {
    const heard = [event('a1', 'own', 1, 1)];
    const draft = {kind: 'thought' as const, text: 'Hm', messageId: null};
    const session = (id: string, status: 'idle' | 'working') =>
      ({id, status}) as Parameters<typeof logsOf>[0]['sessions'][number];

    expect(
      logsOf(
        {sessions: [session('own', 'idle'), session('review', 'working')]},
        {own: {events: heard, draft: null}, review: {events: [], draft}},
      ),
    ).toEqual([
      {events: heard, draft: null, status: 'idle'},
      {events: [], draft, status: 'working'},
    ]);
    expect(logsOf({sessions: [session('new', 'idle')]}, {})).toEqual([
      {events: [], draft: null, status: 'idle'},
    ]);
  });

  it('streams nothing while no agent is on a turn', () => {
    const story = storyOf([
      {
        events: [],
        draft: {kind: 'thought', text: 'old', messageId: null},
        status: 'idle',
      },
    ]);

    expect(story.draft).toBeNull();
  });
});
