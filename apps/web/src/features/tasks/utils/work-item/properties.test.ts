import {describe, expect, it} from 'vite-plus/test';
import type {Transition} from '@/lib/api';
import {
  accessPhrase,
  ownMovePhrase,
  sessionName,
  statusPhrase,
} from './properties';

const line = {about: 'note' as const, id: 'x'};

describe('statusPhrase', () => {
  it('says what failed', () => {
    expect(
      statusPhrase(
        {...line, tone: 'failed', text: 'Check failed · pnpm lint, exit 1'},
        {kind: 'agent'},
      ),
    ).toBe('Check failed · pnpm lint, exit 1');
  });

  it('says what needs you, with its question’s number or its command', () => {
    expect(
      statusPhrase(
        {...line, tone: 'needs-you', of: 'Q2', text: 'Which scopes?'},
        {kind: 'agent'},
      ),
    ).toBe('Q2 Which scopes?');
    expect(
      statusPhrase(
        {
          ...line,
          tone: 'needs-you',
          text: 'Asks to run',
          code: 'pnpm db:migrate',
        },
        {kind: 'agent'},
      ),
    ).toBe('Asks to run pnpm db:migrate');
  });

  it('says its agent is working, or idle, or that it waits for you in your column', () => {
    expect(
      statusPhrase({...line, tone: 'working', text: 'Ran'}, {kind: 'agent'}),
    ).toBe('Claude Code is working');
    expect(
      statusPhrase({...line, tone: 'quiet', text: 'Done'}, {kind: 'agent'}),
    ).toBe('Claude Code is idle');
    expect(statusPhrase(null, {kind: 'manual'})).toBe('Waits for you');
  });
});

describe('accessPhrase', () => {
  it('says whether its agent can change code there, or only read, or that you work it', () => {
    expect(accessPhrase({kind: 'agent', canEdit: true})).toEqual({
      kind: 'edit',
      text: 'Claude Code can change code here',
    });
    expect(accessPhrase({kind: 'agent', canEdit: false})).toEqual({
      kind: 'read',
      text: 'Claude Code can only read here',
    });
    expect(accessPhrase({kind: 'manual', canEdit: false})).toEqual({
      kind: 'you',
      text: 'You work it here',
    });
  });
});

const stamps = {createdAt: new Date(0), updatedAt: new Date(0)};

function transition(
  from: string,
  to: string,
  trigger: Transition['trigger'],
  before: Transition['before'] = [],
): Transition {
  return {
    id: `${from}-${to}`,
    workflowId: 'board',
    fromColumnId: from,
    toColumnId: to,
    name: `${from} to ${to}`,
    trigger,
    prompt: '',
    formLabel: null,
    before,
    after: [],
    ...stamps,
  };
}

const columns = [
  {id: 'doing', name: 'In progress'},
  {id: 'review', name: 'Review'},
  {id: 'merged', name: 'Merged'},
] as Parameters<typeof ownMovePhrase>[0]['columns'];

describe('ownMovePhrase', () => {
  it('says where it goes once its agent finishes and its checks pass', () => {
    expect(
      ownMovePhrase(
        {
          columns,
          transitions: [
            transition('doing', 'review', 'agent_finished', [
              {type: 'run_check', command: 'pnpm lint'},
            ]),
          ],
        },
        'doing',
      ),
    ).toBe(
      'Goes to Review by itself when Claude Code finishes and pnpm lint passes.',
    );
  });

  it('names every gate, and none when there are none', () => {
    expect(
      ownMovePhrase(
        {
          columns,
          transitions: [
            transition('doing', 'review', 'agent_finished', [
              {type: 'run_check', command: 'pnpm lint'},
              {type: 'run_check', command: null},
              {type: 'test_cases_passed'},
              {type: 'questions_answered'},
            ]),
          ],
        },
        'doing',
      ),
    ).toBe(
      'Goes to Review by itself when Claude Code finishes, pnpm lint passes, its test cases pass and its questions are answered.',
    );
    expect(
      ownMovePhrase(
        {
          columns,
          transitions: [transition('doing', 'review', 'agent_finished')],
        },
        'doing',
      ),
    ).toBe('Goes to Review by itself when Claude Code finishes.');
  });

  it('says where it goes at once, along an automatic transition', () => {
    expect(
      ownMovePhrase(
        {columns, transitions: [transition('review', 'merged', 'auto')]},
        'review',
      ),
    ).toBe('Goes on to Merged by itself.');
  });

  it('says nothing where only the person moves it', () => {
    expect(
      ownMovePhrase(
        {columns, transitions: [transition('review', 'merged', 'manual')]},
        'review',
      ),
    ).toBeNull();
  });
});

describe('sessionName', () => {
  it('names a work item’s own session, and the ones its columns keep', () => {
    expect(sessionName({columnId: null}, columns)).toBe('Its own session');
    expect(sessionName({columnId: 'review'}, columns)).toBe('Review’s session');
  });
});
