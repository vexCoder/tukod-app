import {describe, expect, it} from 'vite-plus/test';
import type {BoardWorkItem, SessionEvent} from '@/lib/api';
import {itemLineOf, oneLineOf, openQuestionsOf, roundsOf} from './one-line';

let seq = 0;

/** An event in the work item's own session, a second after the one before. */
function event(type: string, data: unknown, id = `e${seq + 1}`): SessionEvent {
  seq += 1;
  return {
    id,
    sessionId: 'own',
    seq,
    createdAt: new Date(Date.UTC(2026, 10, 30, 14, 0, seq)),
    type,
    data,
    workItemId: 'w3',
  };
}

/** The workflow refusing a drag into In progress, as the story logs it. */
const refused = () =>
  event('move_refused', {
    from: 'To do',
    to: 'In progress',
    by: 'person',
    message: '3 at a time',
  });
const asked = (number: number, text: string) =>
  event('question_asked', {
    number,
    text,
    options: [
      {label: 'openid email profile', description: 'Sign-in only'},
      {label: '…plus calendar.readonly', description: null},
    ],
    multiple: false,
  });

describe('oneLineOf', () => {
  it('says nothing for a work item nobody has worked on', () => {
    expect(oneLineOf({events: [], statuses: []})).toBeNull();
  });

  it('says the workflow refused a move, where to and why (handover §6)', () => {
    const refusal = refused();

    expect(oneLineOf({events: [refusal], statuses: ['idle']})).toEqual({
      tone: 'failed',
      about: 'refused',
      text: 'Move to In progress refused: 3 at a time',
      id: refusal.id,
    });
  });

  it('says a named agent got stuck, and why', () => {
    const stuck = event('turn_stuck', {
      agent: 'Build',
      message: 'it ran out of room to answer',
    });

    expect(oneLineOf({events: [stuck], statuses: ['idle']})).toEqual({
      tone: 'failed',
      about: 'turn',
      text: 'Build got stuck: it ran out of room to answer',
      id: stuck.id,
    });
  });

  it('forgets a refusal or a stuck agent once the work item moves, or a new prompt goes out, as the board does', () => {
    const stuck = () =>
      event('turn_stuck', {agent: 'Build', message: 'it refused'});
    for (const failure of [refused, stuck]) {
      for (const after of [
        () =>
          event('moved', {from: 'To do', to: 'In progress', by: 'workflow'}),
        () =>
          event('prompt', {
            text: 'Do W3',
            source: {from: 'Workflow', nodeId: 'n1'},
          }),
      ]) {
        const line = oneLineOf({
          events: [failure(), after()],
          statuses: ['idle'],
        });
        expect(line?.tone).not.toBe('failed');
      }
    }
  });

  it('keeps a refusal when a turn ends', () => {
    expect(
      oneLineOf({
        events: [refused(), event('stop', {stopReason: 'end_turn'})],
        statuses: ['idle'],
      })?.tone,
    ).toBe('failed');
  });

  it('says a turn failed until the next turn starts', () => {
    const failed = event('failed', {message: 'The agent exited.'});

    expect(oneLineOf({events: [failed], statuses: ['idle']})).toEqual({
      tone: 'failed',
      about: 'turn',
      text: 'Turn failed · The agent exited.',
      id: failed.id,
    });
    expect(
      oneLineOf({
        events: [failed, event('prompt', {text: 'Try again'})],
        statuses: ['working'],
      })?.tone,
    ).toBe('working');
  });

  it('says what its agent asks to run while it waits for the answer', () => {
    const ask = event('permission_asked', {
      toolCallId: 't9',
      toolCall: {id: 't9', title: 'pnpm db:migrate'},
    });

    expect(
      oneLineOf({events: [asked(1, 'Where?'), ask], statuses: ['waiting']}),
    ).toEqual({
      tone: 'needs-you',
      about: 'permission',
      text: 'Asks to run',
      code: 'pnpm db:migrate',
      id: ask.id,
    });
  });

  it('puts a failure before what needs you', () => {
    const refusal = refused();
    const ask = event('permission_asked', {
      toolCallId: 't9',
      toolCall: {id: 't9', title: 'pnpm db:migrate'},
    });

    expect(oneLineOf({events: [refusal, ask], statuses: ['waiting']})?.id).toBe(
      refusal.id,
    );
  });

  it('says the first question its agent asked that is still open', () => {
    const events = [
      asked(1, 'Where do tokens live?'),
      event('question_answered', {number: 1, answer: 'The OS keychain'}),
      asked(2, 'Which scopes do we ask for?'),
      asked(3, 'Which library?'),
    ];

    expect(oneLineOf({events, statuses: ['working']})).toEqual({
      tone: 'needs-you',
      about: 'question',
      of: 'Q2',
      text: 'Which scopes do we ask for?',
      id: 'q2',
    });
  });

  it('says what its agent is doing while it works', () => {
    const call = event('tool_call', {
      toolCallId: 't1',
      title: 'pnpm test',
      kind: 'execute',
      status: 'in_progress',
      rawInput: {command: 'pnpm test'},
    });

    expect(
      oneLineOf({
        events: [event('prompt', {text: 'Do W3'}), call],
        statuses: ['working'],
      }),
    ).toEqual({
      tone: 'working',
      about: 'tool',
      tool: 'execute',
      text: 'Ran',
      code: 'pnpm test',
      id: call.id,
    });
  });

  it('says its agent works on a turn that has nothing in it yet', () => {
    expect(
      oneLineOf({
        events: [event('prompt', {text: 'Do W3'})],
        statuses: ['working'],
      }),
    ).toMatchObject({tone: 'working', text: 'Working…'});
  });

  it('says its agent works on what the workflow told it, and nothing once it is idle', () => {
    const told = event('prompt', {
      text: 'Do W3, "Auth settings screen".',
      source: {from: 'Workflow', nodeId: 'n1'},
    });

    expect(oneLineOf({events: [told], statuses: ['working']})).toEqual({
      tone: 'working',
      about: 'message',
      text: 'Working…',
      id: told.id,
    });
    expect(oneLineOf({events: [told], statuses: ['idle']})).toBeNull();
  });

  it('says the first line of what its agent said last, quietly once it stopped', () => {
    const said = event('message', {
      text: 'T1 and T2 pass.\nT3 fails.',
      messageId: null,
    });

    expect(
      oneLineOf({
        events: [event('prompt', {text: 'Do W3'}), said],
        statuses: ['idle'],
      }),
    ).toEqual({
      tone: 'quiet',
      about: 'message',
      text: 'T1 and T2 pass.',
      id: said.id,
    });
  });

  it('says how the board last moved it, quietly', () => {
    const moved = event('moved', {
      from: 'Todo',
      to: 'In progress',
      colors: {from: 'gray', to: 'amber'},
      by: 'person',
    });

    expect(oneLineOf({events: [moved], statuses: ['idle']})).toEqual({
      tone: 'quiet',
      about: 'note',
      text: 'Moved from Todo to In progress',
      id: moved.id,
    });
  });
});

describe('itemLineOf', () => {
  type Board = Pick<BoardWorkItem, 'failure' | 'held' | 'sendCounts'>;
  const at = new Date(Date.UTC(2026, 11, 2, 9, 30));
  const calm: Board = {failure: null, held: null, sendCounts: {}};
  const held: Board = {
    failure: {message: 'The workflow stopped a loop. Keep going?', at},
    held: {
      nodeId: 'review',
      agentId: 'build',
      text: 'Fix what the review found',
      at: at.toISOString(),
    },
    sendCounts: {review: 5},
  };
  const working = {
    tone: 'working' as const,
    about: 'tool' as const,
    text: 'Ran',
    code: 'pnpm test',
    id: 'e1',
  };

  it('leads with a move just refused, over everything else', () => {
    expect(
      itemLineOf(held, working, {
        text: 'Move to In progress refused: 3 at a time',
        id: 'r1',
      }),
    ).toEqual({
      tone: 'failed',
      about: 'refused',
      text: 'Move to In progress refused: 3 at a time',
      id: 'r1',
    });
  });

  it('says a stopped loop waits on you, with its rounds, over what its agent did', () => {
    expect(itemLineOf(held, working)).toEqual({
      tone: 'needs-you',
      about: 'loop',
      text: 'Stopped after 5 rounds',
      id: `held-${at.toISOString()}`,
    });
  });

  it('says what the board says failed when the story says nothing failed', () => {
    const failed: Board = {
      ...calm,
      failure: {message: 'Build got stuck: it refused', at},
    };

    expect(itemLineOf(failed, working)).toEqual({
      tone: 'failed',
      about: 'move',
      text: 'Build got stuck: it refused',
      id: `failure-${at.getTime()}`,
    });
    expect(itemLineOf(failed, null)?.text).toBe('Build got stuck: it refused');
  });

  it('keeps the story’s own words for what failed', () => {
    const line = {
      tone: 'failed' as const,
      about: 'refused' as const,
      text: 'Move to In progress refused: 3 at a time',
      id: 'e9',
    };

    expect(
      itemLineOf({...calm, failure: {message: '3 at a time', at}}, line),
    ).toBe(line);
  });

  it('is the story’s line when the board says nothing', () => {
    expect(itemLineOf(calm, working)).toBe(working);
    expect(itemLineOf(calm, null)).toBeNull();
  });
});

describe('roundsOf', () => {
  it('counts the sends of the node the loop was held at, and none with nothing held', () => {
    const held = {
      nodeId: 'review',
      agentId: 'build',
      text: 'Again',
      at: '2026-12-02T09:30:00.000Z',
    };

    expect(roundsOf({held, sendCounts: {review: 5, other: 2}})).toBe(5);
    expect(roundsOf({held: null, sendCounts: {review: 5}})).toBe(0);
  });
});

describe('openQuestionsOf', () => {
  it('gives the questions its agent asked that aren’t answered, with their options and who asked', () => {
    const q2 = asked(2, 'Which scopes do we ask for?');
    const events = [
      asked(1, 'Where do tokens live?'),
      q2,
      event('question_answered', {number: 1, answer: 'The OS keychain'}),
    ];

    expect(openQuestionsOf(events)).toEqual([
      {
        number: 2,
        text: 'Which scopes do we ask for?',
        options: [
          {label: 'openid email profile', description: 'Sign-in only'},
          {label: '…plus calendar.readonly', description: null},
        ],
        multiple: false,
        sessionId: 'own',
        at: q2.createdAt,
      },
    ]);
  });
});
