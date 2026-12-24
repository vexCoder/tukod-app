import {describe, expect, it} from 'vite-plus/test';
import type {TaskEvent} from '@/lib/api';
import {activityOf, doersOf, lastWrote, mergedEvents} from './activity';

let seq = 0;

/** An event of the task's, a second after the one before, from `author`'s session. */
function event(
  author: string,
  type: string,
  data: unknown,
  sessionId = author === 'tukod' ? 'story' : `s-${author}`,
): TaskEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId,
    seq,
    createdAt: new Date(Date.UTC(2026, 11, 2, 9, 0, seq)),
    type,
    data,
    workItemId: null,
    author,
  };
}

const CLAUDE = () => 'Claude Code';

describe('lastWrote', () => {
  it('is when you last commented or asked for changes, not an agent’s asking', () => {
    const comment = event('tukod', 'comment', {text: 'Why?'});
    const yours = event('tukod', 'changes_requested', {by: 'person'});
    const theirs = event('tukod', 'changes_requested', {by: 'agent'});
    const answered = event('Build', 'prompt', {text: 'Yes'});

    expect(lastWrote([comment, theirs, answered])).toBe(comment.createdAt);
    expect(lastWrote([comment, yours, theirs])).toBe(yours.createdAt);
    expect(lastWrote([theirs, answered])).toBeNull();
  });
});

describe('activityOf', () => {
  it('says a comment is yours, boxed, from the task’s story', () => {
    const comment = event('tukod', 'comment', {text: 'Keep the old provider'});

    expect(activityOf([comment])).toEqual([
      {
        kind: 'said',
        id: comment.id,
        author: 'You',
        mine: true,
        text: 'Keep the old provider',
        at: comment.createdAt,
      },
    ]);
  });

  it('says what the workflow sent a named agent as its own, not as something you said', () => {
    const sent = event('Build', 'prompt', {
      text: 'Do the work items of TUK-12.',
      source: {from: 'Workflow', nodeId: 'n1'},
      cause: {event: 'task_moved', byPerson: false},
    });

    expect(activityOf([sent], {profileOf: CLAUDE})).toEqual([
      {
        kind: 'sent',
        id: sent.id,
        at: sent.createdAt,
        to: 'Build',
        text: 'Do the work items of TUK-12.',
        fresh: false,
      },
    ]);
  });

  it('doesn’t say your comment again as it was passed on to the agent that answers it', () => {
    const comment = event('tukod', 'comment', {text: 'Why a new table?'});
    const passed = event('Build', 'prompt', {
      text: 'The person commented on TUK-12: Why a new table?',
      source: {from: 'Workflow'},
      cause: {event: 'comment_added', byPerson: true},
    });
    const answer = event('Build', 'message', {text: 'It holds the tokens.'});

    expect(activityOf([comment, passed, answer])).toMatchObject([
      {kind: 'said', id: comment.id, text: 'Why a new table?'},
      {kind: 'agent', events: [answer]},
    ]);
  });

  it('nor when it interrupted the agent’s work, which goes on with it', () => {
    const passed = event('Build', 'prompt', {
      text: 'The person commented on TUK-12: Use port 80.',
      note: 'Go on with what you were doing.',
      source: {from: 'Workflow'},
      cause: {event: 'task_moved', byPerson: true},
    });

    expect(activityOf([passed])).toEqual([]);
  });

  describe('a turn stopped', () => {
    const stop = () => event('Build', 'stop', {stopReason: 'cancelled'});
    const comment = () => event('tukod', 'comment', {text: 'Use port 80.'});
    const passed = () =>
      event('Build', 'prompt', {
        text: 'The person commented on TUK-12: Use port 80.',
        source: {from: 'Workflow'},
        cause: {event: 'comment_added', byPerson: true},
      });
    /** What the end of Build's turn says of itself, once these happened. */
    const interrupted = (...events: TaskEvent[]) =>
      activityOf(events)
        .flatMap(entry => (entry.kind === 'agent' ? entry.events : []))
        .filter(e => e.type === 'stop')
        .map(e => (e.data as {interrupted?: boolean}).interrupted ?? false);

    it('is interrupted when it is to read your comment', () => {
      expect(interrupted(comment(), stop(), passed())).toEqual([true]);
    });

    it('isn’t when it was stopped before you commented, or is told nothing', () => {
      expect(interrupted(stop(), comment(), passed())).toEqual([false]);
      expect(interrupted(comment(), stop())).toEqual([false]);
    });

    it('isn’t when only another agent is told', () => {
      const other = {...passed(), author: 'Reviewer', sessionId: 's-Reviewer'};

      expect(interrupted(comment(), stop(), other)).toEqual([false]);
    });
  });

  it('says what a Send of the workflow made of your comment, as any other Send', () => {
    const sent = event('Reviewer', 'prompt', {
      text: 'Look at what the person said.',
      source: {from: 'Workflow', nodeId: 'n7'},
      cause: {event: 'comment_added', byPerson: true},
    });

    expect(activityOf([sent])).toMatchObject([
      {kind: 'sent', to: 'Reviewer', text: 'Look at what the person said.'},
    ]);
  });

  it('says a Send no node is named for, when no comment set it off', () => {
    const sent = event('Build', 'prompt', {
      text: 'Carry on.',
      source: {from: 'Workflow'},
      cause: {event: 'task_moved', byPerson: false},
    });

    expect(activityOf([sent])).toMatchObject([{kind: 'sent', to: 'Build'}]);
  });

  it('says a prompt that came from nowhere named is yours', () => {
    const asked = event('Build', 'prompt', {text: 'Try again'});

    expect(activityOf([asked])).toMatchObject([
      {kind: 'said', author: 'You', mine: true, text: 'Try again'},
    ]);
  });

  it('leaves out what tukod told the agent after your words', () => {
    const note = 'Go on with what you were doing.';
    const asked = event('Build', 'prompt', {
      text: `Try again\n\n${note}`,
      note,
    });

    expect(activityOf([asked])).toMatchObject([
      {kind: 'said', author: 'You', text: 'Try again'},
    ]);
  });

  it('names a named agent’s stretch with its coding agent, like Build · Claude Code, its events together', () => {
    const thought = event('Build', 'thought', {text: 'Look at the routes'});
    const said = event('Build', 'message', {text: 'Done.', messageId: null});

    expect(activityOf([thought, said], {profileOf: CLAUDE})).toEqual([
      {
        kind: 'agent',
        id: `run-${thought.id}`,
        author: 'Build · Claude Code',
        name: 'Build',
        sessionId: 's-Build',
        events: [thought, said],
        draft: null,
      },
    ]);
  });

  it('names an agent alone when its coding agent isn’t known', () => {
    expect(
      activityOf([event('Reviewer', 'message', {text: 'Looks fine.'})]),
    ).toMatchObject([{kind: 'agent', author: 'Reviewer'}]);
  });

  it('keeps the pictures on a comment, or on what was sent', () => {
    const shot = {mimeType: 'image/png', data: 'AQID'};
    const comment = event('tukod', 'comment', {text: '', images: [shot]});
    const sent = event('Build', 'prompt', {
      text: 'Match the picture.',
      images: [shot],
      source: {from: 'Workflow', nodeId: 'n1'},
    });

    expect(activityOf([comment, sent])).toMatchObject([
      {kind: 'said', mine: true, text: '', images: [shot]},
      {kind: 'sent', to: 'Build', images: [shot]},
    ]);
  });

  it('keeps the files on a comment, or on what was sent', () => {
    const plan = {name: 'plan.pdf', path: 'C:\\sent\\plan.pdf', size: 3};
    const comment = event('tukod', 'comment', {text: '', files: [plan]});
    const sent = event('Build', 'prompt', {
      text: 'Follow it.',
      files: [plan],
      source: {from: 'Workflow', nodeId: 'n1'},
    });

    expect(activityOf([comment, sent])).toMatchObject([
      {kind: 'said', mine: true, text: '', files: [plan]},
      {kind: 'sent', to: 'Build', files: [plan]},
    ]);
  });

  it('starts a new stretch after something else is said, and for each agent in turn', () => {
    const events = [
      event('Build', 'message', {text: 'One'}),
      event('tukod', 'comment', {text: 'Hm'}),
      event('Build', 'message', {text: 'Two'}),
      event('Reviewer', 'message', {text: 'Three'}),
      event('Build', 'message', {text: 'Four'}),
    ];

    expect(
      activityOf(events, {profileOf: CLAUDE}).map(entry =>
        entry.kind === 'agent'
          ? `${entry.author}: ${entry.events.length}`
          : entry.kind,
      ),
    ).toEqual([
      'Build · Claude Code: 1',
      'said',
      'Build · Claude Code: 1',
      'Reviewer · Claude Code: 1',
      'Build · Claude Code: 1',
    ]);
  });

  it('keeps how a tool call ended with the call, when something of the task’s came between', () => {
    const call = event('Build', 'tool_call', {
      toolCallId: 't1',
      title: 'start_work_item',
    });
    const started = event('tukod', 'item_started', {
      number: 1,
      title: 'Users table',
      agent: 'Build',
    });
    const other = event('Build', 'tool_call', {
      toolCallId: 't2',
      title: 'Read',
    });
    const ended = event('Build', 'tool_update', {
      toolCallId: 't1',
      status: 'completed',
    });
    // Another agent's call may have the same id.
    const theirs = event('Reviewer', 'tool_update', {
      toolCallId: 't1',
      status: 'failed',
    });

    expect(
      activityOf([call, started, other, ended, theirs]).map(e =>
        e.kind === 'agent' ? e.events.map(({id}) => id) : e.kind,
      ),
    ).toEqual([[call.id, ended.id], 'event', [other.id], [theirs.id]]);
  });

  it('puts moves on the rail, by you when you dragged it and by Workflow when it moved it, with their columns’ colours', () => {
    const dragged = event('tukod', 'moved', {
      from: 'To do',
      to: 'In progress',
      colors: {from: 'gray', to: 'amber'},
      by: 'person',
    });
    const moved = event('tukod', 'moved', {
      from: 'In progress',
      to: 'Done',
      colors: {from: 'amber', to: 'green'},
      by: 'workflow',
    });

    expect(activityOf([dragged, moved])).toEqual([
      {
        kind: 'event',
        id: dragged.id,
        at: dragged.createdAt,
        event: {
          type: 'moved',
          by: 'You',
          from: {name: 'To do', color: 'gray'},
          to: {name: 'In progress', color: 'amber'},
        },
      },
      {
        kind: 'event',
        id: moved.id,
        at: moved.createdAt,
        event: {
          type: 'moved',
          by: 'Workflow',
          from: {name: 'In progress', color: 'amber'},
          to: {name: 'Done', color: 'green'},
        },
      },
    ]);
  });

  it('puts a refused move, a stuck agent and a stopped loop on the rail too', () => {
    const events = [
      event('tukod', 'move_refused', {
        from: 'To do',
        to: 'In progress',
        by: 'person',
        message: '3 at a time',
      }),
      event('tukod', 'turn_stuck', {agent: 'Build', message: 'it refused'}),
      event('tukod', 'loop_stopped', {agent: 'Build', rounds: 5}),
    ];

    expect(activityOf(events).map(e => e.kind === 'event' && e.event)).toEqual([
      {type: 'refused', by: 'You', to: 'In progress', message: '3 at a time'},
      {type: 'stuck', agent: 'Build', message: 'it refused'},
      {type: 'loop', agent: 'Build', rounds: 5},
    ]);
  });

  it('says who moved it when one of its agents did, by name', () => {
    const moved = (by: Record<string, unknown>) =>
      event('tukod', 'moved', {from: 'In progress', to: 'Review', ...by});

    expect(
      activityOf([
        moved({by: 'agent', agent: 'Reviewer'}),
        moved({by: 'agent'}),
      ]).map(e => e.kind === 'event' && e.event),
    ).toEqual([
      {
        type: 'moved',
        by: 'Reviewer',
        from: {name: 'In progress', color: null},
        to: {name: 'Review', color: null},
      },
      {
        type: 'moved',
        by: 'An agent',
        from: {name: 'In progress', color: null},
        to: {name: 'Review', color: null},
      },
    ]);
  });

  it('says a move from no column, a colour it doesn’t know as none, and leaves out one to nowhere', () => {
    expect(
      activityOf([
        event('tukod', 'moved', {
          from: null,
          to: 'To do',
          colors: {from: null, to: 'plaid'},
          by: 'person',
        }),
        event('tukod', 'moved', {from: 'To do', by: 'person'}),
      ]).map(e => e.kind === 'event' && e.event),
    ).toEqual([
      {
        type: 'moved',
        by: 'You',
        from: null,
        to: {name: 'To do', color: null},
      },
    ]);
  });

  it('puts each work item’s start and end on the rail, with who does it and what it did', () => {
    const started = event('tukod', 'item_started', {
      number: 3,
      title: 'Auth settings screen',
      agent: 'Build',
    });
    const finished = event('tukod', 'item_finished', {
      number: 3,
      title: 'Auth settings screen',
      outcome: 'The screen links to the consent page.',
    });

    expect(activityOf([started, finished])).toEqual([
      {
        kind: 'event',
        id: started.id,
        at: started.createdAt,
        event: {
          type: 'item_started',
          number: 3,
          title: 'Auth settings screen',
          agent: 'Build',
        },
      },
      {
        kind: 'event',
        id: finished.id,
        at: finished.createdAt,
        event: {
          type: 'item_finished',
          number: 3,
          title: 'Auth settings screen',
          outcome: 'The screen links to the consent page.',
        },
      },
    ]);
  });

  it.each([
    [
      'work_stopped',
      {agent: 'Build', why: 'stopped', message: 'Build was stopped.'},
      {type: 'paused', agent: 'Build', message: 'Build was stopped.'},
    ],
    [
      'kept_going',
      {agent: 'Build'},
      {type: 'note', text: 'You told Build to continue'},
    ],
    [
      'archived',
      {},
      {type: 'note', text: 'Archived, and its folder was deleted'},
    ],
  ])('says %s in words', (type, data, says) => {
    expect(
      activityOf([event('tukod', type, data)]).map(
        e => e.kind === 'event' && e.event,
      ),
    ).toEqual([says]);
  });

  it('says Its agent for a named agent the story doesn’t name', () => {
    expect(
      activityOf([
        event('tukod', 'turn_stuck', {message: 'The workflow changed.'}),
        event('tukod', 'loop_stopped', {rounds: 5}),
        event('tukod', 'session_cleared', {}),
        event('tukod', 'item_started', {number: 1, title: 'Google client'}),
      ]).map(e => e.kind === 'event' && e.event),
    ).toEqual([
      {type: 'stuck', agent: 'Its agent', message: 'The workflow changed.'},
      {type: 'loop', agent: 'Its agent', rounds: 5},
      {type: 'cleared', agent: 'Its agent'},
      {
        type: 'item_started',
        number: 1,
        title: 'Google client',
        agent: 'Its agent',
      },
    ]);
  });

  it('says the changes you asked for as one thing you said, each work item’s first, then the task’s', () => {
    const asked = event('tukod', 'changes_requested', {
      by: 'person',
      items: [
        {number: 1, text: 'Rename the client.'},
        {number: 3, text: 'Handle a failed sign-in.'},
      ],
      text: 'Say it in the README too.',
    });

    expect(activityOf([asked])).toEqual([
      {
        kind: 'said',
        id: asked.id,
        author: 'You',
        mine: true,
        asks: true,
        text: 'W1: Rename the client.\n\nW3: Handle a failed sign-in.\n\nSay it in the README too.',
        at: asked.createdAt,
      },
    ]);
  });

  it('says changes an agent asked for are not yours', () => {
    expect(
      activityOf([
        event('tukod', 'changes_requested', {
          by: 'agent',
          agent: 'Reviewer',
          items: [{number: 2, text: 'It drops the redirect.'}],
        }),
      ]),
    ).toMatchObject([
      {
        kind: 'said',
        author: 'Reviewer',
        mine: false,
        asks: true,
        text: 'W2: It drops the redirect.',
      },
    ]);
  });

  it('puts the workflow clearing a named agent’s session on the rail, after its old conversation', () => {
    const said = event('Reviewer', 'message', {text: 'Fix the redirect.'});
    const cleared = event('tukod', 'session_cleared', {agent: 'Reviewer'});

    expect(activityOf([said, cleared], {profileOf: CLAUDE})).toEqual([
      {
        kind: 'agent',
        id: `run-${said.id}`,
        author: 'Reviewer · Claude Code',
        name: 'Reviewer',
        sessionId: 's-Reviewer',
        events: [said],
        draft: null,
      },
      {
        kind: 'event',
        id: cleared.id,
        at: cleared.createdAt,
        event: {type: 'cleared', agent: 'Reviewer'},
      },
    ]);
  });

  it('marks only the first Send to an agent after its session was cleared as a new conversation', () => {
    const sent = (author: string, text: string) =>
      event(author, 'prompt', {text, source: {from: 'Workflow', nodeId: 'n'}});
    const events = [
      sent('Reviewer', 'Review TUK-12.'),
      event('tukod', 'session_cleared', {agent: 'Reviewer'}),
      sent('Build', 'Fix what the Reviewer said.'),
      sent('Reviewer', 'Review TUK-12 again.'),
      sent('Reviewer', 'And the tests.'),
    ];

    expect(
      activityOf(events).flatMap(e =>
        e.kind === 'sent' ? [[e.to, e.text, e.fresh]] : [],
      ),
    ).toEqual([
      ['Reviewer', 'Review TUK-12.', false],
      ['Build', 'Fix what the Reviewer said.', false],
      ['Reviewer', 'Review TUK-12 again.', true],
      ['Reviewer', 'And the tests.', false],
    ]);
  });

  it('marks no Send as a new conversation once a comment passed on had started it', () => {
    const events = [
      event('tukod', 'session_cleared', {agent: 'Reviewer'}),
      event('Reviewer', 'prompt', {
        text: 'The person commented on TUK-12: Is it safe?',
        source: {from: 'Workflow'},
        cause: {event: 'comment_added', byPerson: true},
      }),
      event('Reviewer', 'prompt', {
        text: 'Review TUK-12 again.',
        source: {from: 'Workflow', nodeId: 'n1'},
        cause: {event: 'task_moved', byPerson: false},
      }),
    ];

    expect(activityOf(events).filter(e => e.kind === 'sent')).toMatchObject([
      {text: 'Review TUK-12 again.', fresh: false},
    ]);
  });

  it('leaves out what the story keeps only for the workflow editor', () => {
    expect(
      activityOf([
        event('tukod', 'workflow_ran', {event: 'task_moved', nodes: ['n1']}),
      ]),
    ).toEqual([]);
  });

  it('streams what an agent says now at the end of its stretch, or as a new one', () => {
    const said = event('Build', 'message', {text: 'Reading'});
    const chunk = {
      kind: 'message' as const,
      text: 'Now the tests',
      messageId: null,
    };

    expect(
      activityOf([said], {
        profileOf: CLAUDE,
        draft: {sessionId: 's-Build', author: 'Build', chunk},
      }),
    ).toMatchObject([{kind: 'agent', events: [said], draft: chunk}]);
    expect(
      activityOf([said], {
        profileOf: CLAUDE,
        draft: {sessionId: 's-Reviewer', author: 'Reviewer', chunk},
      }),
    ).toMatchObject([
      {kind: 'agent', events: [said], draft: null},
      {
        kind: 'agent',
        author: 'Reviewer · Claude Code',
        sessionId: 's-Reviewer',
        events: [],
        draft: chunk,
      },
    ]);
  });
});

describe('mergedEvents', () => {
  it('adds what a session’s stream told since, with its agent as author, each event once, in the order they happened', () => {
    const first = event('Build', 'message', {text: 'One'});
    const moved = event('tukod', 'moved', {from: 'A', to: 'B', by: 'person'});
    const streamed = event('Build', 'message', {text: 'Two'});
    const {author: _author, ...bare} = streamed;
    const {author: _first, ...firstBare} = first;

    expect(
      mergedEvents(
        [first, moved],
        [
          {
            sessionId: 's-Build',
            author: 'Build',
            events: [firstBare, bare],
            draft: null,
          },
        ],
      ),
    ).toEqual([first, moved, streamed]);
  });

  it('orders events from different sessions by when they happened', () => {
    const late = event('Build', 'message', {text: 'Late'});
    const early = {...event('tukod', 'comment', {text: 'Early'})};
    early.createdAt = new Date(late.createdAt.getTime() - 1000);

    expect(mergedEvents([late, early], []).map(e => e.id)).toEqual([
      early.id,
      late.id,
    ]);
  });
});

describe('doersOf', () => {
  it('is the agent that last started each work item', () => {
    const started = (number: number, agent?: string) =>
      event('tukod', 'item_started', {number, title: 'Users table', agent});

    expect(
      doersOf([
        started(1, 'Build'),
        started(2, 'Build'),
        event('tukod', 'item_finished', {number: 1, agent: 'Reviewer'}),
        started(1, 'Docs'),
        // One logged before events said who.
        started(2),
      ]),
    ).toEqual(
      new Map([
        [1, 'Docs'],
        [2, 'Build'],
      ]),
    );
  });
});
