import {describe, expect, it} from 'vite-plus/test';
import type {SessionLine} from '@/utils/session-feed/line';
import {taskLine} from './line';
import type {WatchedSession} from './progress';

const working: WatchedSession = {sessionId: 's1', number: 1, status: 'working'};
const waiting: WatchedSession = {sessionId: 's2', number: 2, status: 'waiting'};

const ran: SessionLine = {
  tone: 'working',
  mark: 'execute',
  text: 'Ran pnpm test',
  id: 'c1',
};
const failed: SessionLine = {
  tone: 'failed',
  mark: 'failed',
  text: 'Check failed · pnpm lint, exit 1',
  id: 'n1',
};
const asks: SessionLine = {
  tone: 'needs-you',
  mark: 'asks',
  text: 'Asks to run',
  code: 'pnpm db:migrate',
  id: 'q1',
};

const question = (number: number, text: string, answered = false) => ({
  id: `question-${number}`,
  number,
  text,
  answeredAt: answered ? new Date('2026-11-30T12:00:00Z') : null,
});

const refused = {
  number: 3,
  message: 'Not passed yet: T2 (failed).',
  at: new Date('2026-11-30T12:00:00Z'),
};

const nothing = {
  watched: null,
  sessionLine: null,
  failure: null,
  questions: [],
  awaitingOk: 0,
};

describe('taskLine', () => {
  it('shows what a busy agent hit as failed, over everything else', () => {
    expect(
      taskLine({
        watched: working,
        sessionLine: failed,
        failure: refused,
        questions: [question(1, 'Which pages?')],
        awaitingOk: 2,
      }),
    ).toEqual({...failed, of: 'W1'});
  });

  it('shows what went wrong with a work item’s last move as failed when no busy agent says what failed', () => {
    const line = {
      tone: 'failed',
      mark: 'failed',
      of: 'W3',
      text: 'Not passed yet: T2 (failed).',
      id: `failure-3-${refused.at.getTime()}`,
    };
    expect(
      taskLine({
        watched: waiting,
        sessionLine: asks,
        failure: refused,
        questions: [question(1, 'Which pages?')],
        awaitingOk: 1,
      }),
    ).toEqual(line);
    expect(
      taskLine({
        ...nothing,
        watched: working,
        sessionLine: ran,
        failure: refused,
      }),
    ).toEqual(line);
    expect(taskLine({...nothing, failure: refused})).toEqual(line);
  });

  it('shows what a waiting agent asks to run, over open questions', () => {
    expect(
      taskLine({
        ...nothing,
        watched: waiting,
        sessionLine: asks,
        questions: [question(1, 'Which pages?')],
      }),
    ).toEqual({...asks, of: 'W2'});
  });

  it('says a waiting agent waits for you before its ask is in', () => {
    expect(taskLine({...nothing, watched: waiting})).toEqual({
      tone: 'needs-you',
      mark: 'waiting',
      of: 'W2',
      text: 'Waits for you',
      id: 'waits-s2',
    });
  });

  it('shows the first question not yet answered, over approvals and work', () => {
    expect(
      taskLine({
        ...nothing,
        watched: working,
        sessionLine: ran,
        questions: [
          question(3, 'Which order?'),
          question(1, 'Done already?', true),
          question(2, 'Which pages should it cover?'),
        ],
        awaitingOk: 1,
      }),
    ).toEqual({
      tone: 'needs-you',
      mark: 'question',
      of: 'Q2',
      text: 'Which pages should it cover?',
      id: 'question-2',
    });
  });

  it('says how many work items wait for your OK', () => {
    expect(taskLine({...nothing, awaitingOk: 3})).toEqual({
      tone: 'needs-you',
      mark: 'approve',
      text: '3 work items wait for your OK',
      id: 'approve-3',
    });
    expect(taskLine({...nothing, awaitingOk: 1})).toMatchObject({
      text: '1 work item waits for your OK',
    });
  });

  it('shows what a working agent is doing, as its work item’s', () => {
    expect(taskLine({...nothing, watched: working, sessionLine: ran})).toEqual({
      ...ran,
      of: 'W1',
    });
  });

  it('says a working agent works until its log says more', () => {
    const working2 = {...working, sessionId: 's9', number: 4};
    expect(taskLine({...nothing, watched: working2})).toEqual({
      tone: 'working',
      mark: null,
      of: 'W4',
      text: 'Working',
      id: 'works-s9',
    });
    expect(
      taskLine({
        ...nothing,
        watched: working2,
        sessionLine: {tone: 'quiet', mark: null, text: 'Old words', id: 'm1'},
      }),
    ).toMatchObject({text: 'Working'});
  });

  it('has no line when nothing is going on', () => {
    expect(
      taskLine({...nothing, questions: [question(1, 'Done?', true)]}),
    ).toBeNull();
  });
});
