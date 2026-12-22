import {describe, expect, it} from 'vite-plus/test';
import type {Chat, Question} from '@/lib/api';
import {
  agentName,
  answerOf,
  askerOf,
  inOrder,
  nextNumber,
  questionsMeta,
} from './questions';
import {agentSession, workItem} from '../../testing/records';

const at = new Date('2026-11-30T14:04:00');

function question(fields: Partial<Question> & Pick<Question, 'number'>) {
  return {
    id: `q${fields.number}`,
    taskId: 'task-1',
    text: `Question ${fields.number}`,
    options: [],
    multiple: false,
    chosenOptions: [],
    customAnswer: null,
    answeredAt: null,
    workItemId: null,
    sessionId: null,
    createdAt: at,
    updatedAt: at,
    ...fields,
  } satisfies Question;
}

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

describe('agentName', () => {
  it('names an agent tukod knows as people do, and any other by its id', () => {
    expect(agentName('claude-code')).toBe('Claude Code');
    expect(agentName('codex')).toBe('codex');
    expect(agentName(undefined)).toBe('Claude Code');
  });
});

describe('inOrder', () => {
  it('puts the open questions first, then the answered ones, each by number', () => {
    const questions = [
      question({number: 3, answeredAt: at}),
      question({number: 4}),
      question({number: 1, answeredAt: at}),
      question({number: 2}),
    ];

    expect(inOrder(questions).map(q => q.number)).toEqual([2, 4, 1, 3]);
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
  it('is the work item’s agent when one asked, and it hears the answer', () => {
    expect(
      askerOf(
        question({number: 2, workItemId: 'item-3', sessionId: 's3'}),
        [workItem(1), workItem(3)],
        [agentSession('s3', 'idle')],
      ),
    ).toEqual({
      askedBy: 'Claude Code on W3',
      answersTo: 'Claude Code on W3',
    });
  });

  it('is the chat when its agent asked', () => {
    expect(
      askerOf(
        question({number: 3, sessionId: 'chat-1'}),
        [workItem(1)],
        [session('chat-1')],
      ),
    ).toEqual({
      askedBy: 'chat',
      answersTo: 'Claude Code in the chat',
    });
  });

  it('is the person for one they asked, the answer going to whoever works the task', () => {
    expect(
      askerOf(question({number: 4}), [workItem(1)], [session('chat-1')]),
    ).toEqual({askedBy: 'You', answersTo: 'whoever works this task'});
  });

  it('is an agent, unnamed, when its session is in neither', () => {
    expect(
      askerOf(question({number: 5, sessionId: 'gone'}), [workItem(1)], []),
    ).toEqual({askedBy: 'Claude Code', answersTo: 'Claude Code'});
  });

  it('says which coding agent asked about a work item', () => {
    expect(
      askerOf(
        question({number: 2, workItemId: 'item-3', sessionId: 's3'}),
        [workItem(3)],
        [agentSession('s3', 'idle', {agent: 'codex'})],
      ),
    ).toEqual({askedBy: 'codex on W3', answersTo: 'codex on W3'});
  });

  it('isn’t the chat when one of the task’s agents asked about no work item', () => {
    expect(
      askerOf(
        question({number: 6, sessionId: 's3'}),
        [workItem(3)],
        [agentSession('s3', 'idle')],
      ),
    ).toEqual({askedBy: 'Claude Code', answersTo: 'Claude Code'});
  });
});
