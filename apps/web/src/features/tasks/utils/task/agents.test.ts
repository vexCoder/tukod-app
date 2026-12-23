import {describe, expect, it} from 'vite-plus/test';
import type {TaskAgent, TaskEvent} from '@/lib/api';
import {taskAgent} from '../../testing/records';
import {agentRows, runningFor} from './agents';

const AGENTS = [
  {id: 'agent-build', name: 'Build', agent: 'claude-code'},
  {id: 'agent-review', name: 'Reviewer', agent: 'antigravity'},
];

/** 13:40 on the day, and so on. */
const at = (hh: number, mm: number, ss = 0) =>
  new Date(2026, 11, 2, hh, mm, ss);
/** A clock as the page shows one: `14:09`. */
const clock = (when: Date) =>
  `${String(when.getHours()).padStart(2, '0')}:${String(when.getMinutes()).padStart(2, '0')}`;

let seq = 0;

/** The workflow ended the agent's conversation then, as the task's story says it. */
function cleared(agent: string, createdAt: Date): TaskEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId: 'story',
    seq,
    createdAt,
    type: 'session_cleared',
    data: {agent},
    workItemId: null,
    author: 'tukod',
  };
}

const rows = (agents: TaskAgent[], events: TaskEvent[] = []) =>
  agentRows(AGENTS, agents, events, at(14, 10), clock);
const lineOf = (fields: Partial<TaskAgent>) => {
  const [row] = rows([taskAgent({running: false, at: null, ...fields})]);
  return [row!.line, row!.tone];
};

describe('runningFor', () => {
  it('counts minutes and seconds, and hours once it takes one', () => {
    expect(runningFor(0)).toBe('0:00');
    expect(runningFor(9_900)).toBe('0:09');
    expect(runningFor(134_000)).toBe('2:14');
    expect(runningFor(3_729_000)).toBe('1:02:09');
  });

  it('never counts below nothing, when the clocks differ', () => {
    expect(runningFor(-3_000)).toBe('0:00');
  });
});

describe('agentRows', () => {
  it('says which run and for how long, in the workflow’s order', () => {
    expect(
      rows([
        taskAgent({
          id: 'agent-review',
          name: 'Reviewer',
          at: at(14, 7, 46),
        }),
        taskAgent({at: at(13, 9, 55)}),
      ]),
    ).toEqual([
      {
        id: 'agent-build',
        name: 'Build',
        agent: 'claude-code',
        running: true,
        canContinue: false,
        line: 'running · 1:00:05',
        tone: 'quiet',
      },
      {
        id: 'agent-review',
        name: 'Reviewer',
        agent: 'antigravity',
        running: true,
        canContinue: false,
        line: 'running · 2:14',
        tone: 'quiet',
      },
    ]);
    expect(rows([taskAgent({at: null})])[0]!.line).toBe('running');
  });

  it('says why one stopped: faint for what you did, red for a failure, orange for what waits on you', () => {
    expect(lineOf({why: 'stopped'})).toEqual(['stopped by you', 'quiet']);
    expect(lineOf({why: 'stopped', message: 'tukod was closed'})).toEqual([
      'stopped · tukod was closed',
      'quiet',
    ]);
    expect(lineOf({why: 'told'})).toEqual([
      'stopped · you told it to wait',
      'quiet',
    ]);
    expect(lineOf({why: 'told', message: 'until the server is up'})).toEqual([
      'stopped · until the server is up',
      'quiet',
    ]);
    expect(
      lineOf({why: 'loop', message: 'went round 5 times on its own'}),
    ).toEqual(['stopped · went round 5 times on its own', 'quiet']);
    expect(lineOf({why: 'unanswered'})).toEqual([
      'stopped · its question was removed',
      'quiet',
    ]);
    expect(lineOf({why: 'failed', message: 'no internet'})).toEqual([
      'stopped · failed: no internet',
      'failed',
    ]);
    expect(lineOf({why: 'question', question: 2})).toEqual([
      'stopped · asked you Q2',
      'needs-you',
    ]);
    expect(lineOf({why: 'permission'})).toEqual([
      'stopped · asks for your OK',
      'needs-you',
    ]);
    expect(lineOf({why: 'finished', at: at(14, 2)})).toEqual([
      'stopped · finished at 14:02',
      'quiet',
    ]);
    expect(lineOf({why: 'finished'})).toEqual(['stopped', 'quiet']);
  });

  it('says which can go on', () => {
    const can = (canContinue: boolean) =>
      rows([taskAgent({running: false, why: 'stopped', canContinue})])[0]!
        .canContinue;

    expect([can(true), can(false)]).toEqual([true, false]);
  });

  it('says when an agent’s conversation was last ended, until it has a new one', () => {
    const events = [
      cleared('Reviewer', at(14, 0)),
      cleared('Reviewer', at(14, 9)),
    ];

    expect(rows([], events)).toEqual([
      {
        id: 'agent-review',
        name: 'Reviewer',
        agent: 'antigravity',
        running: false,
        canContinue: false,
        line: 'stopped · its conversation ended at 14:09',
        tone: 'quiet',
      },
    ]);
    expect(
      rows([taskAgent({id: 'agent-review', at: at(14, 9, 30)})], events)[0]!
        .line,
    ).toBe('running · 0:30');
  });

  it('leaves out the agents that never worked on it, and one the workflow no longer has', () => {
    expect(
      rows([taskAgent({id: 'gone'})], [cleared('Planner', at(9, 0))]),
    ).toEqual([]);
  });
});
