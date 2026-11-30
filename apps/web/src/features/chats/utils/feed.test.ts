import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {feedOf, openPermissions, whereOf} from './feed';

let seq = 0;
/** An event saved `at` seconds into the session. */
function ev(type: string, data: unknown, at = 0): SessionEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId: 's',
    seq,
    createdAt: new Date(Date.UTC(2026, 10, 30, 14, 7, at)),
    type,
    data,
  } as SessionEvent;
}

describe('whereOf', () => {
  it('reads where the person was from what the agent was told', () => {
    expect(whereOf("The person is looking at TUK-12's board.")).toBe(
      "TUK-12's board",
    );
  });

  it('is null when the agent was told nothing of it', () => {
    expect(whereOf(undefined)).toBeNull();
    expect(whereOf('Something else.')).toBeNull();
  });
});

describe('feedOf', () => {
  it('shows your words and the agent’s as messages, in order', () => {
    const items = feedOf([
      ev('prompt', {text: 'How does the board pick a session?'}, 0),
      ev('message', {text: 'By the column’s session.', messageId: null}, 4),
    ]);

    expect(items).toMatchObject([
      {kind: 'you', text: 'How does the board pick a session?'},
      {kind: 'agent', text: 'By the column’s session.', streaming: false},
    ]);
  });

  it('says where you were with what you sent, and keeps it until you move', () => {
    const items = feedOf([
      ev('prompt', {
        text: 'One',
        context: "The person is looking at TUK-12's board.",
      }),
      ev('prompt', {text: 'Two'}),
      ev('prompt', {
        text: 'Three',
        context: 'The person is looking at the project’s facts.',
      }),
    ]);

    expect(items.map(i => i.kind === 'you' && i.where)).toEqual([
      "TUK-12's board",
      "TUK-12's board",
      'the project’s facts',
    ]);
  });

  it('puts what happened between messages in one run of activity', () => {
    const items = feedOf([
      ev('prompt', {text: 'Go'}, 0),
      ev('thought', {text: 'Looking at the service', messageId: null}, 6),
      ev(
        'tool_call',
        {
          sessionUpdate: 'tool_call',
          toolCallId: 't1',
          title: 'Read file',
          kind: 'read',
          status: 'pending',
          locations: [{path: 'W:\\tukod\\board.service.ts'}],
        },
        7,
      ),
      ev(
        'tool_call',
        {
          sessionUpdate: 'tool_call',
          toolCallId: 't2',
          title: 'grep',
          kind: 'search',
          status: 'pending',
          rawInput: {pattern: 'ColumnSession'},
        },
        8,
      ),
      ev('message', {text: 'Done reading.', messageId: null}, 10),
    ]);

    expect(items.map(i => i.kind)).toEqual(['you', 'activity', 'agent']);
    expect(items[1]).toMatchObject({
      kind: 'activity',
      items: [
        {kind: 'thought', text: 'Looking at the service', ms: 6000},
        {
          kind: 'tool',
          verb: 'Read',
          target: 'board.service.ts',
          status: 'running',
        },
        {
          kind: 'tool',
          verb: 'Searched',
          target: 'ColumnSession',
          status: 'running',
        },
      ],
    });
  });

  it('keeps one line per tool call, changed in place as its updates come', () => {
    const items = feedOf([
      ev('prompt', {text: 'Test it'}),
      ev('tool_call', {
        toolCallId: 't1',
        title: 'pnpm test',
        kind: 'execute',
        status: 'pending',
        rawInput: {command: 'pnpm test'},
      }),
      ev('thought', {text: 'Waiting', messageId: null}),
      ev('tool_update', {
        toolCallId: 't1',
        status: 'failed',
        content: [{type: 'content', content: {type: 'text', text: '1 failed'}}],
      }),
    ]);

    const [, activity] = items;
    expect(activity).toMatchObject({
      kind: 'activity',
      items: [
        {
          kind: 'tool',
          verb: 'Ran',
          target: 'pnpm test',
          status: 'failed',
          output: '1 failed',
        },
        {kind: 'thought'},
      ],
    });
  });

  it('ends a turn with how long it took and how many tools it used, or that it was stopped', () => {
    const items = feedOf([
      ev('prompt', {text: 'Go'}, 0),
      ev(
        'tool_call',
        {toolCallId: 't1', title: 'a', kind: 'read', status: 'completed'},
        2,
      ),
      ev(
        'tool_call',
        {toolCallId: 't2', title: 'b', kind: 'read', status: 'completed'},
        3,
      ),
      ev('stop', {stopReason: 'end_turn'}, 18),
      ev('prompt', {text: 'Again'}, 20),
      ev('cancel', {}, 21),
      ev('stop', {stopReason: 'cancelled'}, 21),
    ]);

    const ends = items
      .flatMap(i => (i.kind === 'activity' ? i.items : []))
      .filter(a => a.kind === 'end');
    expect(ends).toMatchObject([
      {stopped: false, ms: 18000, tools: 2},
      {stopped: true, ms: 1000, tools: 0},
    ]);
  });

  it('shows a permission question until it is answered, then its answer', () => {
    const asking = [
      ev('prompt', {text: 'Migrate'}),
      ev('permission_asked', {
        toolCallId: 't9',
        toolCall: {title: 'pnpm db:migrate'},
      }),
    ];

    expect(openPermissions(feedOf(asking))).toMatchObject([
      {toolCallId: 't9', title: 'pnpm db:migrate', answer: null},
    ]);
    const answered = feedOf([
      ...asking,
      ev('permission', {toolCallId: 't9', decision: 'allow', request: {}}),
    ]);
    expect(openPermissions(answered)).toEqual([]);
    expect(answered[1]).toMatchObject({
      items: [{kind: 'permission', answer: 'allow'}],
    });
  });

  it('says what failed a turn, and what the board did to a work item', () => {
    const items = feedOf([
      ev('moved', {
        from: 'Todo',
        to: 'In progress',
        transition: 'Start',
        by: 'person',
      }),
      ev('check_ran', {command: 'pnpm lint', exitCode: 1, output: 'x'}),
      ev('question_asked', {number: 2, text: 'Which pages?'}),
      ev('failed', {reason: 'error', message: 'The agent exited.'}),
    ]);

    expect(items).toMatchObject([
      {
        kind: 'activity',
        items: [
          {kind: 'note', tone: 'quiet', text: 'Moved from Todo to In progress'},
          {
            kind: 'note',
            tone: 'failed',
            text: 'Check failed · pnpm lint, exit 1',
          },
          {kind: 'note', tone: 'needs-you', text: 'Asked Q2: Which pages?'},
          {kind: 'failed', message: 'The agent exited.'},
        ],
      },
    ]);
  });

  it('leaves out what says nothing to a person', () => {
    expect(
      feedOf([
        ev('usage', {used: 1, size: 2}),
        ev('settings', {}),
        ev('setting', {id: 'model', value: 'opus'}),
      ]),
    ).toEqual([]);
  });

  it('shows the text streaming in after what was saved', () => {
    const saved = [ev('prompt', {text: 'Hi'}, 0)];

    expect(
      feedOf(saved, {kind: 'message', text: 'Hel', messageId: null}).at(-1),
    ).toEqual({
      kind: 'agent',
      id: 'draft',
      text: 'Hel',
      at: null,
      streaming: true,
    });
    expect(
      feedOf(saved, {kind: 'thought', text: 'Hmm', messageId: null}).at(-1),
    ).toMatchObject({
      kind: 'thinking',
      text: 'Hmm',
      since: saved[0]!.createdAt,
    });
  });
});
