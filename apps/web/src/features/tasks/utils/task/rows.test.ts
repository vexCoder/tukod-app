import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {question} from '../../testing/records';
import type {ActivityEntry, StoryEvent} from './activity';
import type {AsksNow} from './asks';
import {inView, type Row, rowsOf} from './rows';

const time = (minute: number) => new Date(2026, 10, 30, 14, minute);

let ids = 0;
const ev = (
  type: string,
  minute: number,
  data: unknown,
  id = `e${(ids += 1)}`,
): SessionEvent => ({
  id,
  sessionId: 's1',
  seq: 1,
  type,
  data,
  createdAt: time(minute),
  workItemId: null,
});
/** A command that ran from one minute to another; it goes on with no end. */
const ran = (id: string, from: number, to?: number, status = 'completed') => [
  ev('tool_call', from, {toolCallId: id, title: id, kind: 'execute'}, id),
  ...(to === undefined
    ? []
    : [ev('tool_update', to, {toolCallId: id, status})]),
];
const message = (id: string, minute: number) =>
  ev('message', minute, {text: id}, id);

const agent = (
  id: string,
  events: SessionEvent[],
  more: Partial<Extract<ActivityEntry, {kind: 'agent'}>> = {},
): ActivityEntry => ({
  kind: 'agent',
  id,
  author: 'Build · Claude Code',
  name: 'Build',
  sessionId: 's1',
  events,
  draft: null,
  ...more,
});
const said = (id: string, minute: number): ActivityEntry => ({
  kind: 'said',
  id,
  author: 'You',
  mine: true,
  text: id,
  at: time(minute),
});
const story = (
  id: string,
  minute: number,
  event: StoryEvent,
): ActivityEntry => ({
  kind: 'event',
  id,
  at: time(minute),
  event,
});
const moved: StoryEvent = {
  type: 'moved',
  by: 'You',
  from: null,
  to: {name: 'Done', color: null},
};

const NOW: AsksNow = {readOnly: false, questions: [], waiting: []};
const WORKS = new Set(['s1']);
const IDLE = new Set<string>();
const idsOf = (rows: readonly Row[]) => rows.map(row => row.id);

describe('rowsOf', () => {
  it('has one thing after another, the newest first, whoever did each', () => {
    const rows = rowsOf(
      [
        story('move', 1, moved),
        agent('a', [
          ...ran('one', 2, 2),
          message('hi', 3),
          ...ran('two', 4, 4),
        ]),
        said('yours', 5),
        agent('b', [message('bye', 6)]),
      ],
      NOW,
      IDLE,
    );

    expect(idsOf(rows)).toEqual([
      'b bye',
      'yours',
      'two',
      'a hi',
      'one',
      'move',
    ]);
  });

  it('has what a fold opens to newest first too', () => {
    const [row] = rowsOf(
      [agent('a', [...ran('x', 1, 1), ...ran('y', 2, 2), ...ran('z', 3, 3)])],
      NOW,
      IDLE,
    );

    expect(row!.of).toMatchObject({
      kind: 'line',
      line: {
        kind: 'fold',
        lines: [{id: 'z'}, {id: 'y'}, {id: 'x'}],
      },
    });
  });

  it('puts one that failed by when it ended, beside the fold it is kept out of', () => {
    const calls = (broke: number) =>
      idsOf(
        rowsOf(
          [
            agent('a', [
              ...ran('x', 1, 1),
              ...ran('broke', broke, broke, 'failed'),
              ...ran('y', 3, 3),
              ...ran('z', 4, 4),
            ]),
          ],
          NOW,
          IDLE,
        ),
      );

    expect(calls(2)).toEqual(['fold-x', 'broke']);
    expect(calls(5)).toEqual(['broke', 'fold-x']);
  });

  it('keeps what goes on now over everything, though something came after it', () => {
    const entries = [
      agent('a', ran('long', 1)),
      said('yours', 2),
      agent('b', [message('hi', 3)], {
        draft: {kind: 'message', text: 'And'} as never,
      }),
    ];

    expect(rowsOf(entries, NOW, WORKS).map(r => [r.id, r.now])).toEqual([
      ['b draft', true],
      ['long', true],
      ['b hi', false],
      ['yours', false],
    ]);
  });

  it('keeps none over the rest once its agent is through, as when it was cut off', () => {
    const entries = [agent('a', ran('long', 1)), said('yours', 2)];

    expect(idsOf(rowsOf(entries, NOW, IDLE))).toEqual(['yours', 'long']);
  });

  it('has what an agent asks to run on top, in every view', () => {
    const asks = ev(
      'permission_asked',
      1,
      {toolCallId: 't9', toolCall: {}},
      'ok',
    );
    const rows = rowsOf([agent('a', [asks]), said('yours', 2)], NOW, WORKS);

    expect(idsOf(rows)).toEqual(['ok', 'yours']);
    expect(idsOf(inView(rows, 'comments'))).toEqual(['ok', 'yours']);
    expect(idsOf(inView(rows, 'work'))).toEqual(['ok']);
  });

  it('says once why an agent stopped, as the task’s story does', () => {
    const failed = ev('failed', 1, {message: 'It closed.'}, 'broke');
    const stuck = (message: string): StoryEvent => ({
      type: 'stuck',
      agent: 'Build',
      message,
    });

    expect(
      idsOf(
        rowsOf(
          [agent('a', [failed]), story('s', 1, stuck('It closed.'))],
          NOW,
          IDLE,
        ),
      ),
    ).toEqual(['s']);
    // Alone, it is said the same way.
    expect(rowsOf([agent('a', [failed])], NOW, IDLE)).toMatchObject([
      {id: 'broke', of: {kind: 'event', event: stuck('It closed.')}},
    ]);
    expect(
      idsOf(
        rowsOf(
          [
            agent('a', [ev('stop', 1, {stopReason: 'cancelled'}, 'end')]),
            story('p', 1, {
              type: 'paused',
              agent: 'Build',
              message: 'Build was stopped.',
            }),
          ],
          NOW,
          IDLE,
        ),
      ),
    ).toEqual(['p']);
  });

  describe('questions', () => {
    const asked = (number: number, minute: number) =>
      ev(
        'question_asked',
        minute,
        {taskId: 'task-1', number, text: `Q${number}?`},
        `ask${number}`,
      );
    const q1 = question({number: 1, id: 'q1'});
    const q2 = question({number: 2, id: 'q2'});
    const entries = [agent('a', [asked(1, 1), asked(2, 2)])];

    it('has each open one as a row to answer it at, where it was asked', () => {
      const now = {...NOW, questions: [q1, q2]};

      expect(rowsOf(entries, now, IDLE)).toMatchObject([
        {
          id: 'ask2',
          in: ['comments', 'work'],
          of: {kind: 'open', question: q2},
        },
        {
          id: 'ask1',
          in: ['comments', 'work'],
          of: {kind: 'open', question: q1},
        },
      ]);
    });

    it('leaves out those up over the thread', () => {
      const now = {...NOW, questions: [q1, q2], waiting: [q2]};

      expect(idsOf(rowsOf(entries, now, IDLE))).toEqual(['ask1']);
    });

    it('says those answered in one line, and only reads on a task no one can change', () => {
      const answered = {answeredAt: time(3), customAnswer: 'Yes'};
      const both = [
        {...q1, ...answered},
        {...q2, ...answered},
      ];

      expect(rowsOf(entries, {...NOW, questions: both}, IDLE)).toMatchObject([
        {of: {kind: 'line', line: {kind: 'asked'}}},
      ]);
      expect(
        rowsOf(entries, {...NOW, readOnly: true, questions: [q1, q2]}, IDLE),
      ).toMatchObject([{of: {kind: 'line'}}]);
    });
  });
});

describe('inView', () => {
  it('has what was said in Comments and what was done in Work, and what stopped an agent in both', () => {
    const rows = rowsOf(
      [
        story('move', 1, moved),
        agent('a', [...ran('one', 2, 2), message('hi', 3)]),
        said('yours', 4),
        story('stop', 5, {
          type: 'stuck',
          agent: 'Build',
          message: 'It closed.',
        }),
      ],
      NOW,
      IDLE,
    );

    expect(idsOf(inView(rows, 'all'))).toEqual([
      'stop',
      'yours',
      'a hi',
      'one',
      'move',
    ]);
    expect(idsOf(inView(rows, 'comments'))).toEqual(['stop', 'yours', 'a hi']);
    expect(idsOf(inView(rows, 'work'))).toEqual(['stop', 'one', 'move']);
  });
});
