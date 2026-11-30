import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {oneLineOf, openQuestionsOf} from './one-line';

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
  };
}

const failedCheck = () =>
  event('check_ran', {
    command: 'pnpm lint',
    folder: 'W:\\worktrees\\TUK-12',
    exitCode: 1,
    timedOut: false,
    output: 'error',
  });
const passedCheck = () =>
  event('check_ran', {
    command: 'pnpm lint',
    folder: 'W:\\worktrees\\TUK-12',
    exitCode: 0,
    timedOut: false,
    output: '',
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

  it('says a check failed, with its command and exit code', () => {
    const check = failedCheck();

    expect(oneLineOf({events: [check], statuses: ['idle']})).toEqual({
      tone: 'failed',
      about: 'check',
      text: 'Check failed · pnpm lint, exit 1',
      id: check.id,
    });
  });

  it('says a check took too long', () => {
    const check = event('check_ran', {
      command: 'pnpm test',
      exitCode: null,
      timedOut: true,
      output: '',
    });

    expect(oneLineOf({events: [check], statuses: ['idle']})).toMatchObject({
      tone: 'failed',
      text: 'Check took too long · pnpm test',
    });
  });

  it('keeps the failed check over the refusal it caused', () => {
    const check = failedCheck();
    const events = [
      check,
      event('move_refused', {
        transition: 'Finish',
        action: 'run_check',
        message: '`pnpm lint` failed, with exit code 1.',
      }),
    ];

    expect(oneLineOf({events, statuses: ['idle']})).toMatchObject({
      text: 'Check failed · pnpm lint, exit 1',
      id: check.id,
    });
  });

  it('says what refused a move', () => {
    const events = [
      event('move_refused', {
        transition: 'Approve',
        action: 'test_cases_passed',
        message: 'Not passed yet: T1 (untested).',
      }),
    ];

    expect(oneLineOf({events, statuses: ['idle']})).toMatchObject({
      tone: 'failed',
      about: 'move',
      text: 'Approve refused: Not passed yet: T1 (untested).',
    });
  });

  it('says what failed after a move, and a move that failed', () => {
    expect(
      oneLineOf({
        events: [
          event('action_failed', {
            transition: 'Start',
            action: 'send_prompt',
            message: 'There is no fill-in {task.nope}.',
          }),
        ],
        statuses: [],
      }),
    ).toMatchObject({
      tone: 'failed',
      text: 'After Start: There is no fill-in {task.nope}.',
    });
    expect(
      oneLineOf({
        events: [
          event('move_failed', {transition: 'Finish', message: 'It is gone.'}),
        ],
        statuses: [],
      }),
    ).toMatchObject({
      tone: 'failed',
      text: 'Finish couldn’t move it: It is gone.',
    });
  });

  it('forgets a failed check once one passes, or the work item moves or finishes again', () => {
    for (const after of [
      passedCheck,
      () =>
        event('moved', {
          transition: 'Finish',
          from: 'In progress',
          to: 'Review',
          by: 'agent',
        }),
      () => event('finished', {outcome: 'Fixed the lint'}),
    ]) {
      const line = oneLineOf({
        events: [failedCheck(), after()],
        statuses: ['idle'],
      });
      expect(line?.tone).not.toBe('failed');
    }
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

  it('doesn’t forget a failed check when a turn ends', () => {
    expect(
      oneLineOf({
        events: [failedCheck(), event('stop', {stopReason: 'end_turn'})],
        statuses: ['idle'],
      })?.tone,
    ).toBe('failed');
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
    const check = failedCheck();
    const ask = event('permission_asked', {
      toolCallId: 't9',
      toolCall: {id: 't9', title: 'pnpm db:migrate'},
    });

    expect(oneLineOf({events: [check, ask], statuses: ['waiting']})?.id).toBe(
      check.id,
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

  it('says its agent works on what the board told it, and nothing once it is idle', () => {
    const told = event('prompt', {
      text: 'W3 has come into "Review".',
      source: {column: 'Review'},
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
      transition: 'Start',
      from: 'Todo',
      to: 'In progress',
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
