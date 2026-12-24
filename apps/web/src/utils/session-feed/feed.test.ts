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
  it('shows the pictures sent with your words, or with what the workflow sent', () => {
    const shot = {mimeType: 'image/png', data: 'AQID'};
    const items = feedOf([
      ev('prompt', {text: 'This one', images: [shot]}, 0),
      ev(
        'prompt',
        {
          text: 'The person commented on W1: ',
          images: [shot],
          source: {from: 'Workflow'},
        },
        5,
      ),
      ev('prompt', {text: 'No picture'}, 9),
    ]);

    expect(items).toMatchObject([
      {kind: 'you', text: 'This one', images: [shot]},
      {kind: 'board', text: 'The person commented on W1: ', images: [shot]},
      {kind: 'you', text: 'No picture'},
    ]);
    expect(items[2]).not.toHaveProperty('images');
  });

  it('shows the files sent with your words, or with what the workflow sent', () => {
    const plan = {name: 'plan.pdf', path: 'C:\\sent\\plan.pdf', size: 3};
    const items = feedOf([
      ev('prompt', {text: 'This one', files: [plan]}, 0),
      ev('prompt', {text: 'And', files: [plan], source: {from: 'Workflow'}}, 5),
      ev('prompt', {text: 'No file'}, 9),
    ]);

    expect(items).toMatchObject([
      {kind: 'you', text: 'This one', files: [plan]},
      {kind: 'board', text: 'And', files: [plan]},
      {kind: 'you', text: 'No file'},
    ]);
    expect(items[2]).not.toHaveProperty('files');
  });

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

  it('leaves out what tukod told the agent after your words', () => {
    const note = '(Questions you asked wait for the person. Still open: Q1.)';
    expect(
      feedOf([ev('prompt', {text: `This is a test\n\n${note}`, note})]),
    ).toMatchObject([{kind: 'you', text: 'This is a test'}]);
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

  it('shows the agent thinking while it works with nothing streaming, timed from the last thing it did', () => {
    const items = feedOf([ev('prompt', {text: 'Go'}, 3)], null, true);

    expect(items.at(-1)).toEqual({
      kind: 'thinking',
      id: 'working',
      text: '',
      since: new Date(Date.UTC(2026, 10, 30, 14, 7, 3)),
    });
    expect(feedOf([ev('prompt', {text: 'Go'}, 3)]).map(i => i.kind)).toEqual([
      'you',
    ]);
  });

  it('shows no thinking while a tool runs, or while words stream in', () => {
    const running = feedOf(
      [
        ev('prompt', {text: 'Go'}, 0),
        ev(
          'tool_call',
          {
            sessionUpdate: 'tool_call',
            toolCallId: 't1',
            title: 'grep',
            kind: 'search',
            status: 'in_progress',
            rawInput: {pattern: 'x'},
          },
          2,
        ),
      ],
      null,
      true,
    );
    const streaming = feedOf(
      [ev('prompt', {text: 'Go'}, 0)],
      {kind: 'message', text: 'Lo', messageId: null},
      true,
    );

    expect(running.map(i => i.kind)).toEqual(['you', 'activity']);
    expect(streaming.map(i => i.kind)).toEqual(['you', 'agent']);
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
          words: {verb: 'Read', target: 'board.service.ts', code: true},
          status: 'running',
        },
        {
          kind: 'tool',
          words: {verb: 'Searched for', target: 'ColumnSession', code: true},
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
          words: {verb: 'Ran', target: 'pnpm test', code: true},
          status: 'failed',
          opens: {kind: 'command', command: 'pnpm test', output: '1 failed'},
        },
        {kind: 'thought'},
      ],
    });
  });

  it('says what a call does as its agent said it, with the whole command and its output', () => {
    const items = feedOf([
      ev('tool_call', {
        toolCallId: 't1',
        title: 'pnpm test',
        kind: 'execute',
        rawInput: {command: 'pnpm test'},
        content: [{type: 'content', content: {type: 'text', text: 'Run it'}}],
        reading: {command: 'pnpm test', description: 'Run it', output: ''},
      }),
      ev('tool_update', {
        toolCallId: 't1',
        status: 'completed',
        content: [
          {
            type: 'content',
            content: {type: 'text', text: '```\n2 passed\n```'},
          },
        ],
        reading: {output: '2 passed'},
      }),
    ]);

    expect(items).toMatchObject([
      {
        items: [
          {
            kind: 'tool',
            words: {verb: 'Ran', target: 'pnpm test', code: true},
            says: 'Run it',
            opens: {
              kind: 'command',
              command: 'pnpm test',
              output: '2 passed',
              json: false,
            },
            endedAt: expect.any(Date),
          },
        ],
      },
    ]);
  });

  it('takes the description shown before a command has printed anything for no output', () => {
    const [item] = feedOf([
      ev('tool_call', {
        toolCallId: 't1',
        kind: 'execute',
        title: 'pnpm test',
        content: [{type: 'content', content: {type: 'text', text: 'Run it'}}],
        reading: {description: 'Run it', output: ''},
      }),
    ]);

    expect(item).toMatchObject({
      items: [{opens: {output: ''}, status: 'running'}],
    });
  });

  it('says a tool of tukod’s in words, and one with words of its own by them alone', () => {
    const items = feedOf([
      ev('tool_call', {
        toolCallId: 't1',
        title: 'tukod: add_label',
        kind: 'other',
        rawInput: {},
        reading: {ownTool: 'add_label'},
      }),
      ev('tool_update', {
        toolCallId: 't1',
        rawInput: {name: 'auth'},
        reading: {ownTool: 'add_label'},
      }),
      ev('tool_call', {
        toolCallId: 't2',
        title: 'ToolSearch',
        kind: 'other',
        reading: {description: 'Loaded its tools'},
      }),
    ]);

    expect(items).toMatchObject([
      {
        items: [
          {
            words: {verb: 'Added label', target: 'auth'},
            icon: 'add',
            own: 'add_label',
          },
          {says: 'Loaded its tools', words: {verb: ''}},
        ],
      },
    ]);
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

  it('shows a prompt the board sent as the board’s, from its column, and keeps yours as yours', () => {
    const items = feedOf([
      ev(
        'prompt',
        {
          text: 'Where are we?',
          context: "The person is looking at TUK-12's board.",
        },
        0,
      ),
      ev(
        'prompt',
        {
          text: 'W1 has come into "In progress".\n\nBuild it.',
          source: {nodeId: 'do-it', from: 'Workflow'},
        },
        5,
      ),
      ev('message', {text: 'On it.', messageId: null}, 6),
      ev('prompt', {text: 'And now?'}, 9),
    ]);

    expect(items).toEqual([
      {
        kind: 'you',
        id: items[0]?.id,
        text: 'Where are we?',
        where: "TUK-12's board",
        at: new Date(Date.UTC(2026, 10, 30, 14, 7, 0)),
      },
      {
        kind: 'board',
        id: items[1]?.id,
        text: 'W1 has come into "In progress".\n\nBuild it.',
        from: 'Workflow',
        at: new Date(Date.UTC(2026, 10, 30, 14, 7, 5)),
      },
      {
        kind: 'agent',
        id: items[2]?.id,
        text: 'On it.',
        at: new Date(Date.UTC(2026, 10, 30, 14, 7, 6)),
        streaming: false,
      },
      // Where you were is yours, not the board's: it stays.
      {
        kind: 'you',
        id: items[3]?.id,
        text: 'And now?',
        where: "TUK-12's board",
        at: new Date(Date.UTC(2026, 10, 30, 14, 7, 9)),
      },
    ]);
  });

  it('counts the lines an edit added and removed over its files, its latest diff of each', () => {
    const items = feedOf([
      ev('prompt', {text: 'Go'}),
      ev('tool_call', {
        toolCallId: 't1',
        title: 'Edit board.ts',
        kind: 'edit',
        status: 'pending',
        locations: [{path: 'W:\\tukod\\board.ts'}],
        content: [
          {
            type: 'diff',
            path: 'W:\\tukod\\board.ts',
            oldText: 'a\nb\nc\n',
            newText: 'a\nB\nc\n',
          },
        ],
      }),
      ev('tool_update', {
        toolCallId: 't1',
        status: 'completed',
        content: [
          // Replaces its diff of board.ts.
          {
            type: 'diff',
            path: 'W:\\tukod\\board.ts',
            oldText: 'a\nb\nc\n',
            newText: 'a\nB\nC\nd\n',
          },
          // A new file: every line added.
          {type: 'diff', path: 'W:\\tukod\\new.ts', newText: 'x\ny\n'},
        ],
      }),
      ev('tool_call', {
        toolCallId: 't2',
        title: 'Read it',
        kind: 'read',
        status: 'completed',
      }),
    ]);

    const tools = items.flatMap(i => (i.kind === 'activity' ? i.items : []));
    expect(tools).toMatchObject([
      {
        kind: 'tool',
        words: {verb: 'Edited', target: 'board.ts'},
        status: 'done',
      },
      {kind: 'tool', words: {verb: 'Read'}},
    ]);
    expect(tools.map(t => (t.kind === 'tool' ? t.diff : null))).toEqual([
      {added: 5, removed: 2},
      undefined,
    ]);
  });

  /** The one call these updates are of, as its line has it. */
  const callOf = (...updates: Array<Record<string, unknown>>) => {
    const [item] = feedOf(
      updates.map((data, at) =>
        ev(at === 0 ? 'tool_call' : 'tool_update', {toolCallId: 't1', ...data}),
      ),
    );
    const line = item?.kind === 'activity' ? item.items[0] : undefined;
    if (line?.kind !== 'tool') throw new Error('There is no call.');
    return line;
  };
  const gave = (text: string) => [
    {type: 'content', content: {type: 'text', text}},
  ];

  it('says what a call does as its agent’s reading tells it, whichever update told which part', () => {
    expect(
      callOf(
        {title: 'Skill', kind: 'other', reading: {deed: {act: 'load_skill'}}},
        {reading: {deed: {act: 'load_skill', to: 'code-review'}}},
        {status: 'completed', reading: {deed: {act: 'load_skill'}}},
      ),
    ).toMatchObject({
      icon: 'skill',
      words: {verb: 'Loaded skill', target: 'code-review'},
    });
    expect(
      callOf({
        title: 'linear: get_issue',
        kind: 'other',
        rawInput: {id: 'J1210'},
        reading: {deed: {act: 'use_app', app: 'linear', to: 'get_issue'}},
      }),
    ).toMatchObject({
      icon: 'app',
      words: {verb: 'Linear', target: 'Get issue', about: 'J1210'},
    });
  });

  it('opens a file read to its own lines, saying which when they are not all of it', () => {
    const read = (part: boolean) =>
      callOf(
        {title: 'Read a.ts', kind: 'read', locations: [{path: 'src/a.ts'}]},
        {
          status: 'completed',
          content: gave('40\tlet a;\n41\tlet b;'),
          reading: {
            output: '40\tlet a;\n41\tlet b;',
            file: {path: 'src/a.ts', text: 'let a;\nlet b;\n', from: 40, part},
          },
        },
      );

    expect(read(true)).toMatchObject({
      words: {verb: 'Read', target: 'a.ts', about: 'lines 40–41'},
      opens: {kind: 'file', path: 'src/a.ts', text: 'let a;\nlet b;', from: 40},
    });
    expect(read(false).words).not.toHaveProperty('about');
  });

  it('opens an edit to its lines in every place it changed, with a gap between them', () => {
    const {opens, diff} = callOf({
      title: 'Edit a.ts',
      kind: 'edit',
      status: 'completed',
      content: [
        {type: 'diff', path: 'a.ts', oldText: 'one\ntwo', newText: 'one\n2'},
        {type: 'diff', path: 'a.ts', oldText: 'nine', newText: 'nine\nten'},
      ],
    });

    expect(diff).toEqual({added: 2, removed: 1});
    expect(opens).toEqual({
      kind: 'changes',
      files: [
        {
          path: 'a.ts',
          lines: [
            {kind: 'context', text: 'one'},
            {kind: 'remove', text: 'two'},
            {kind: 'add', text: '2'},
            null,
            {kind: 'context', text: 'nine'},
            {kind: 'add', text: 'ten'},
          ],
        },
      ],
    });
  });

  it('opens what another tool gave as JSON when it is, what a search found as it came, and the rest as Markdown', () => {
    const opens = (kind: string, text: string) =>
      callOf({title: 'x', kind, status: 'completed', content: gave(text)})
        .opens;

    expect(opens('other', '{"id":1}')).toEqual({
      kind: 'json',
      text: '{\n  "id": 1\n}',
    });
    expect(opens('search', 'a.ts\nb.ts')).toEqual({
      kind: 'plain',
      text: 'a.ts\nb.ts',
    });
    expect(opens('fetch', '**So**')).toEqual({
      kind: 'markdown',
      text: '**So**',
    });
    expect(opens('execute', '[1]')).toMatchObject({
      kind: 'command',
      output: '[\n  1\n]',
      json: true,
    });
    expect(opens('other', '')).toBeUndefined();
  });

  it('says what one that failed couldn’t do, and opens to why', () => {
    expect(
      callOf({
        title: 'tukod: create_task',
        kind: 'other',
        status: 'failed',
        rawInput: {title: 'Sign in', goal: 'So people can.'},
        content: gave('There is no branch called “develop”.'),
        reading: {ownTool: 'create_task'},
      }),
    ).toMatchObject({
      words: {verb: 'Couldn’t create task', target: 'Sign in'},
      status: 'failed',
      opens: {kind: 'markdown', text: 'There is no branch called “develop”.'},
    });
  });

  it('says once, on its own line, that the person said no to a call, with nothing it gave', () => {
    const items = feedOf([
      ev('tool_call', {
        toolCallId: 't1',
        title: 'rm -r dist',
        kind: 'execute',
        rawInput: {command: 'rm -r dist'},
        reading: {command: 'rm -r dist', description: 'Delete the build'},
      }),
      ev('permission_asked', {
        toolCallId: 't1',
        toolCall: {title: 'rm -r dist'},
      }),
      ev('permission', {toolCallId: 't1', decision: 'reject'}),
      ev('tool_update', {
        toolCallId: 't1',
        status: 'failed',
        content: gave('The user doesn’t want to proceed.'),
      }),
    ]);

    expect(items).toMatchObject([
      {
        kind: 'activity',
        items: [
          {
            kind: 'tool',
            icon: 'no',
            refused: true,
            says: 'Delete the build',
            words: {verb: 'Ran', target: 'rm -r dist'},
            opens: {kind: 'command', command: 'rm -r dist', output: ''},
          },
        ],
      },
    ]);
    expect(items).toHaveLength(1);
    expect(items[0]).toHaveProperty('items.length', 1);
  });

  it('says which columns a move and a refused one went between, with their colours when the event says', () => {
    const items = feedOf([
      ev('moved', {
        transition: 'Start',
        from: 'Todo',
        to: 'In progress',
        colors: {from: 'gray', to: 'amber'},
        by: 'person',
      }),
      ev('move_refused', {
        from: 'In progress',
        to: 'Review',
        colors: {from: 'amber', to: 'nope'},
        by: 'person',
        message: 'Its tests come first.',
      }),
      ev('moved', {transition: 'Old', from: 'A', to: 'B', by: 'auto'}),
    ]);

    expect(items).toMatchObject([
      {
        kind: 'activity',
        items: [
          {
            kind: 'note',
            tone: 'quiet',
            text: 'Moved from Todo to In progress',
            shows: {
              kind: 'move',
              from: {name: 'Todo', color: 'gray'},
              to: {name: 'In progress', color: 'amber'},
            },
          },
          {
            kind: 'note',
            tone: 'failed',
            text: 'Move to Review refused: Its tests come first.',
            shows: {
              kind: 'move',
              from: {name: 'In progress', color: 'amber'},
              to: {name: 'Review', color: null},
            },
          },
          {
            kind: 'note',
            text: 'Moved from A to B',
            shows: {
              kind: 'move',
              from: {name: 'A', color: null},
              to: {name: 'B', color: null},
            },
          },
        ],
      },
    ]);
  });

  it('keeps what a check printed, and how it ended', () => {
    const items = feedOf([
      ev('check_ran', {
        command: 'pnpm test',
        folder: 'W:\\wt',
        exitCode: 1,
        timedOut: false,
        output: '1 failed\n2 passed',
      }),
      ev('check_ran', {
        command: 'pnpm lint',
        folder: 'W:\\wt',
        exitCode: null,
        timedOut: true,
        output: '',
      }),
    ]);

    expect(items).toMatchObject([
      {
        kind: 'activity',
        items: [
          {
            tone: 'failed',
            text: 'Check failed · pnpm test, exit 1',
            shows: {
              kind: 'check',
              command: 'pnpm test',
              exitCode: 1,
              timedOut: false,
              output: '1 failed\n2 passed',
            },
          },
          {
            tone: 'failed',
            text: 'Check took too long · pnpm lint',
            shows: {
              kind: 'check',
              command: 'pnpm lint',
              exitCode: null,
              timedOut: true,
              output: '',
            },
          },
        ],
      },
    ]);
  });

  it('puts an answer with the question it is to, on the task it was asked on', () => {
    const asked = (taskId: string, question: string) =>
      ev('question_asked', {taskId, number: 1, text: question});
    const items = feedOf([
      asked('t1', 'Which pages?'),
      asked('t2', 'Which name?'),
      ev('prompt', {text: 'One moment'}),
      ev('question_answered', {taskId: 't1', number: 1, answer: 'Sign-in'}),
      ev('question_answered', {taskId: 't1', number: 1, answer: 'All'}),
    ]);

    const shown = (
      taskId: string,
      question: string,
      answer: string | null,
    ) => ({kind: 'asked', taskId, number: 1, question, answer});
    expect(items).toMatchObject([
      {
        kind: 'activity',
        items: [
          {tone: 'quiet', shows: shown('t1', 'Which pages?', 'All')},
          {tone: 'needs-you', shows: shown('t2', 'Which name?', null)},
        ],
      },
      {kind: 'you'},
    ]);
    // It says nothing on its own.
    expect(items).toHaveLength(2);
  });

  it('reads a message that told answers as the answers', () => {
    const [item] = feedOf([
      ev('prompt', {
        text: 'Your questions on TUK-12. The person: …',
        answers: [
          {taskId: 't1', number: 1, question: 'Where?', answer: 'Here'},
          {taskId: 't1', number: 2, question: 'When?', answer: null},
          {
            taskId: 't1',
            number: 3,
            question: 'Who?',
            answer: 'Me',
            was: 'You',
          },
        ],
      }),
    ]);

    expect(item).toMatchObject({
      kind: 'you',
      answers: [
        {question: 'Where?', answer: 'Here'},
        {question: 'When?', answer: null},
        {question: 'Who?', answer: 'Me', was: 'You'},
      ],
    });
  });

  it('says which test case its agent marked, and how', () => {
    expect(
      feedOf([
        ev('test_marked', {number: 1, status: 'passed', note: null}),
        ev('test_marked', {number: 3, status: 'failed', note: 'It threw.'}),
        ev('test_marked', {status: 'passed'}),
      ]),
    ).toMatchObject([
      {
        kind: 'activity',
        items: [
          {
            kind: 'note',
            tone: 'quiet',
            text: 'Marked T1 ✓',
            shows: {kind: 'marked', number: 1, passed: true, note: null},
          },
          {
            kind: 'note',
            tone: 'quiet',
            text: 'Marked T3 ✗',
            shows: {
              kind: 'marked',
              number: 3,
              passed: false,
              note: 'It threw.',
            },
          },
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
