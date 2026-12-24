import {describe, expect, it} from 'vite-plus/test';
import type {Chat} from '@/lib/api';
import {
  answerOf,
  askerOf,
  inOrder,
  nextNumber,
  questionsMeta,
  saidOf,
  stillUp,
  upOf,
  waitingFrom,
} from './questions';
import {agentSession, question} from '../../testing/records';

const at = new Date('2026-11-30T14:04:00');

const SCOPES = [
  {label: 'openid email profile', description: 'Sign-in only.'},
  {label: '…plus calendar.readonly', description: null},
];

/** One of the project's chats. */
function session(id: string, agent = 'claude-code'): Chat {
  return {
    ...agentSession(id, 'idle', {
      agent,
      taskId: null,
      agentId: null,
    }),
    title: null,
  };
}

describe('stillUp', () => {
  const asked = (number: number, minute: number) =>
    question({number, createdAt: new Date(2026, 10, 30, 14, minute)});
  const [q1, q2] = [asked(1, 1), asked(2, 5)];

  it('has those asked since the person last wrote, or all when they never did', () => {
    expect(stillUp([q1!, q2!], null)).toEqual([q1, q2]);
    expect(stillUp([q1!, q2!], new Date(2026, 10, 30, 14, 3))).toEqual([q2]);
    expect(stillUp([q1!, q2!], new Date(2026, 10, 30, 14, 6))).toEqual([]);
  });
});

describe('inOrder', () => {
  it('goes by number, one answered staying where it is', () => {
    const questions = [
      question({number: 3, answeredAt: at}),
      question({number: 4}),
      question({number: 1, answeredAt: at}),
      question({number: 2}),
    ];

    expect(inOrder(questions).map(q => q.number)).toEqual([1, 2, 3, 4]);
  });
});

describe('questionsMeta', () => {
  it('counts the open and the answered ones', () => {
    expect(
      questionsMeta([
        question({number: 1, answeredAt: at}),
        question({number: 2}),
        question({number: 3, answeredAt: at}),
      ]),
    ).toBe('1 open · 2 answered');
  });

  it('leaves out a count of none, and says nothing with no questions', () => {
    expect(questionsMeta([question({number: 1})])).toBe('1 open');
    expect(questionsMeta([question({number: 1, answeredAt: at})])).toBe(
      '1 answered',
    );
    expect(questionsMeta([])).toBe('');
  });
});

describe('nextNumber', () => {
  it('is one past the highest, and 1 for the first', () => {
    expect(nextNumber([{number: 1}, {number: 4}, {number: 2}])).toBe(5);
    expect(nextNumber([])).toBe(1);
  });
});

describe('answerOf', () => {
  it('is the options picked, with the person’s words under them', () => {
    expect(
      answerOf(
        question({
          number: 2,
          options: SCOPES,
          multiple: true,
          chosenOptions: [0, 1],
          customAnswer: 'Calendar later.',
          answeredAt: at,
        }),
      ),
    ).toEqual({
      answer: 'openid email profile, …plus calendar.readonly',
      words: 'Calendar later.',
    });
  });

  it('is the person’s words alone when no option was picked', () => {
    expect(
      answerOf(
        question({
          number: 1,
          options: SCOPES,
          customAnswer: 'The OS keychain',
          answeredAt: at,
        }),
      ),
    ).toEqual({answer: 'The OS keychain'});
  });

  it('has no words under it when only an option was picked', () => {
    expect(
      answerOf(
        question({
          number: 3,
          options: SCOPES,
          chosenOptions: [1],
          answeredAt: at,
        }),
      ),
    ).toEqual({answer: '…plus calendar.readonly'});
  });
});

describe('askerOf', () => {
  const build = agentSession('s3', 'idle');
  const chat = session('chat-1');

  it('is the task’s agent, the chat, or the person, by the session that asked', () => {
    const from = (sessionId: string | null) =>
      askerOf(question({number: 1, sessionId}), [build, chat]);

    expect(from('s3')).toEqual({kind: 'agent', session: build});
    expect(from('chat-1')).toEqual({kind: 'chat', session: chat});
    expect(from(null)).toEqual({kind: 'person'});
  });

  it('is an agent whose conversation is over when its session is gone', () => {
    expect(
      askerOf(question({number: 1, sessionId: 'gone'}), [build, chat]),
    ).toEqual({kind: 'agent', session: undefined});
  });
});

describe('waitingFrom', () => {
  it('is what the task’s agents asked that is open and not skipped, by number', () => {
    const questions = [
      question({number: 5, sessionId: 's3'}),
      question({number: 4, sessionId: 's3', skippedAt: at}),
      question({number: 3, sessionId: 'chat-1'}),
      question({number: 2, sessionId: 's3'}),
      question({number: 1, sessionId: 's3', answeredAt: at}),
      question({number: 6}),
    ];

    expect(
      waitingFrom(questions, [
        agentSession('s3', 'idle'),
        session('chat-1'),
      ]).map(q => q.number),
    ).toEqual([2, 5]);
  });
});

describe('upOf', () => {
  const [two, five] = [question({number: 2}), question({number: 5})];

  it('is the one picked, or the first when it waits no more', () => {
    expect(upOf([two, five], {id: five.id, goTo: true})).toBe(five);
    expect(upOf([two, five], {id: 'gone', goTo: false})).toBe(two);
    expect(upOf([two, five], null)).toBe(two);
    expect(upOf([], null)).toBeUndefined();
  });
});

describe('saidOf', () => {
  it('has the options picked and the words together', () => {
    const given = {number: 1, options: SCOPES, chosenOptions: [0]};

    expect(saidOf(question(given))).toBe('openid email profile');
    expect(saidOf(question({...given, customAnswer: 'for now'}))).toBe(
      'openid email profile, for now',
    );
  });
});
