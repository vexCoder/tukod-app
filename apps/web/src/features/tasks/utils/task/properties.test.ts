import {describe, expect, it} from 'vite-plus/test';
import type {Attention} from '@/lib/api';
import {boardTask} from '../../testing/records';
import {agentOf, contextWho, statusPhrase} from './properties';

const AT = new Date('2026-12-22T09:30:00Z');
const AGENTS = [
  {id: 'a1', name: 'Build'},
  {id: 'a2', name: 'Reviewer'},
];

const waits = (kind: Attention['kind']): Attention => ({
  kind,
  message: 'Which scopes?',
  at: AT,
});

describe('statusPhrase', () => {
  it('says a closed task is closed before anything else', () => {
    const attention = waits('question');

    expect(
      statusPhrase(boardTask(1, {attention, cancelledAt: AT, approvedAt: AT}), [
        'Build',
      ]),
    ).toBe('Cancelled');
    expect(
      statusPhrase(boardTask(1, {attention, approvedAt: AT}), ['Build']),
    ).toBe('Approved');
  });

  it.each([
    ['question', 'Waits for your answer'],
    ['permission', 'Waits for your OK'],
    ['refused', 'Waits for you'],
    ['stopped', 'Stopped'],
    ['would_lose', 'Not approved yet'],
  ] as const)(
    'says what waits on you for a %s, before who works',
    (kind, said) => {
      expect(
        statusPhrase(boardTask(1, {attention: waits(kind)}), ['Build']),
      ).toBe(said);
    },
  );

  it('says who is doing which work item', () => {
    const workItems = [
      {number: 1, title: 'Google client', status: 'done' as const},
      {number: 2, title: 'Token refresh', status: 'active' as const},
    ];

    expect(statusPhrase(boardTask(1, {workItems}), ['Build'])).toBe(
      'Build is doing W2',
    );
    expect(statusPhrase(boardTask(1, {workItems}), ['Build', 'Reviewer'])).toBe(
      'Build and Reviewer are doing W2',
    );
  });

  it('says who works when no work item is being done, or that nothing runs', () => {
    expect(statusPhrase(boardTask(1), ['Reviewer'])).toBe(
      'Reviewer is working',
    );
    expect(statusPhrase(boardTask(1), ['Build', 'Reviewer'])).toBe(
      'Build and Reviewer are working',
    );
    expect(statusPhrase(boardTask(1), [])).toBe('Nothing runs now');
  });
});

describe('agentOf', () => {
  it('names the named agent a session belongs to, or says Agent for one the board no longer has', () => {
    expect(agentOf({agentId: 'a2'}, AGENTS)).toBe('Reviewer');
    expect(agentOf({agentId: 'gone'}, AGENTS)).toBe('Agent');
    expect(agentOf({agentId: null}, AGENTS)).toBe('Agent');
  });
});

describe('contextWho', () => {
  it('says whose context it is: the coding agent on the task, with its named agent first for the entry', () => {
    expect(
      contextWho({agentId: 'a1', agent: 'claude-code'}, AGENTS, 'TUK-12'),
    ).toEqual({entry: 'Build · Claude Code', head: 'Claude Code on TUK-12'});
  });

  it('keeps the profile’s own id for a coding agent tukod doesn’t know', () => {
    expect(
      contextWho({agentId: 'a2', agent: 'gemini'}, AGENTS, 'TUK-1'),
    ).toEqual({
      entry: 'Reviewer · gemini',
      head: 'gemini on TUK-1',
    });
  });
});
