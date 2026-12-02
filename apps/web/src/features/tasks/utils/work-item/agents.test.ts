import {describe, expect, it} from 'vite-plus/test';
import type {WorkItemEvent} from '@/lib/api';
import {agentSession} from '../../testing/records';
import {agentRows} from './agents';

const AGENTS = [
  {id: 'agent-build', name: 'Build'},
  {id: 'agent-review', name: 'Reviewer'},
];

/** 13:40 on the day, and so on: a time of the frame. */
const at = (hh: number, mm: number) => new Date(2026, 11, 2, hh, mm);

/** A clock as the page shows one: `14:09`. */
const clock = (when: Date) =>
  `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;

let seq = 0;

/** An event of W3's, from `author`'s session or its story. */
function event(
  author: string,
  type: string,
  data: unknown,
  createdAt: Date,
): WorkItemEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId: author === 'tukod' ? 'story' : `s-${author}`,
    seq,
    createdAt,
    type,
    data,
    workItemId: 'item-3',
    author,
  };
}

const cleared = (agent: string, when: Date) =>
  event('tukod', 'session_cleared', {agent}, when);

describe('agentRows', () => {
  it('says what each agent with a conversation does, and since when, a new one after a clear', () => {
    const sessions = [
      agentSession('s-build', 'idle', {createdAt: at(13, 40)}),
      agentSession('s-review-2', 'working', {
        agentId: 'agent-review',
        createdAt: at(14, 9),
      }),
    ];
    const events = [
      event('Reviewer', 'message', {text: 'Fix it.'}, at(13, 55)),
      cleared('Reviewer', at(14, 9)),
    ];

    expect(agentRows(AGENTS, sessions, events, clock)).toEqual([
      {
        name: 'Build',
        working: false,
        line: 'idle · its conversation since 13:40',
      },
      {
        name: 'Reviewer',
        working: true,
        line: 'working · a new conversation since 14:09',
      },
    ]);
  });

  it('never shows a cleared conversation as current: until the next Send it says when it was cleared', () => {
    const events = [
      event('Reviewer', 'message', {text: 'Fix it.'}, at(13, 55)),
      cleared('Reviewer', at(14, 9)),
    ];

    expect(agentRows(AGENTS, [], events, clock)).toEqual([
      {
        name: 'Reviewer',
        working: false,
        line: 'no conversation · cleared at 14:09',
      },
    ]);
  });

  it('says the last clear when there were several, and that a session older than it is over', () => {
    const sessions = [
      agentSession('s-review', 'idle', {
        agentId: 'agent-review',
        createdAt: at(13, 50),
      }),
    ];
    const events = [
      cleared('Reviewer', at(14, 0)),
      cleared('Reviewer', at(14, 9)),
    ];

    expect(agentRows(AGENTS, sessions, events, clock)).toEqual([
      {
        name: 'Reviewer',
        working: false,
        line: 'no conversation · cleared at 14:09',
      },
    ]);
  });

  it('says an agent waiting on you is waiting', () => {
    const sessions = [
      agentSession('s-build', 'waiting', {createdAt: at(9, 5)}),
    ];

    expect(agentRows(AGENTS, sessions, [], clock)).toEqual([
      {
        name: 'Build',
        working: false,
        line: 'waiting on you · its conversation since 09:05',
      },
    ]);
  });

  it('says since when an agent whose session isn’t the item’s own has talked about it', () => {
    const events = [
      event('Reviewer', 'message', {text: 'Looks fine.'}, at(10, 2)),
      event('Reviewer', 'message', {text: 'Done.'}, at(10, 7)),
    ];

    expect(agentRows(AGENTS, [], events, clock)).toEqual([
      {
        name: 'Reviewer',
        working: false,
        line: 'its conversation since 10:02',
      },
    ]);
  });

  it('says such an agent has a new conversation once it talks after a clear', () => {
    const events = [
      event('Reviewer', 'message', {text: 'Fix it.'}, at(13, 55)),
      cleared('Reviewer', at(14, 9)),
      event('Reviewer', 'message', {text: 'Better.'}, at(14, 12)),
    ];

    expect(agentRows(AGENTS, [], events, clock)).toEqual([
      {
        name: 'Reviewer',
        working: false,
        line: 'a new conversation since 14:12',
      },
    ]);
  });

  it('leaves out the agents that never talked about it, and a clear of another agent', () => {
    expect(
      agentRows(AGENTS, [], [cleared('Planner', at(9, 0))], clock),
    ).toEqual([]);
  });
});
