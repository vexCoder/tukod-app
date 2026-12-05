import {describe, expect, it} from 'vite-plus/test';
import type {WorkItemEvent} from '@/lib/api';
import {activityOf, mergedEvents} from './activity';

let seq = 0;

/** An event for W3, a second after the one before, from `author`'s session. */
function event(
  author: string,
  type: string,
  data: unknown,
  sessionId = author === 'tukod' ? 'story' : `s-${author}`,
): WorkItemEvent {
  seq += 1;
  return {
    id: `e${seq}`,
    sessionId,
    seq,
    createdAt: new Date(Date.UTC(2026, 11, 2, 9, 0, seq)),
    type,
    data,
    workItemId: 'w3',
    author,
  };
}

const CLAUDE = () => 'Claude Code';

describe('activityOf', () => {
  it('says a comment is yours, boxed, from the work item’s story', () => {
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

  it('says what the workflow sent a named agent is from Workflow, not you', () => {
    const sent = event('Build', 'prompt', {
      text: 'Do W3, "Auth settings screen".',
      source: {from: 'Workflow', nodeId: 'n1'},
    });

    expect(activityOf([sent], {profileOf: CLAUDE})).toEqual([
      {
        kind: 'said',
        id: sent.id,
        author: 'Workflow',
        mine: false,
        text: 'Do W3, "Auth settings screen".',
        at: sent.createdAt,
        to: 'Build',
        fresh: false,
      },
    ]);
  });

  it('says a prompt that came from nowhere named is yours', () => {
    const asked = event('Build', 'prompt', {text: 'Try again'});

    expect(activityOf([asked])).toMatchObject([
      {kind: 'said', author: 'You', mine: true, text: 'Try again'},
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
      text: 'The person commented on W1: ',
      images: [shot],
      source: {from: 'Workflow'},
    });

    expect(activityOf([comment, sent])).toMatchObject([
      {kind: 'said', mine: true, text: '', images: [shot]},
      {kind: 'said', mine: false, images: [shot]},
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

  it('puts the workflow clearing a named agent’s session on the rail, after its old conversation', () => {
    const said = event('Reviewer', 'message', {text: 'Fix the redirect.'});
    const cleared = event('tukod', 'session_cleared', {agent: 'Reviewer'});

    expect(activityOf([said, cleared], {profileOf: CLAUDE})).toEqual([
      {
        kind: 'agent',
        id: `run-${said.id}`,
        author: 'Reviewer · Claude Code',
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
      sent('Reviewer', 'Review W3.'),
      event('tukod', 'session_cleared', {agent: 'Reviewer'}),
      sent('Build', 'Fix what the Reviewer said.'),
      sent('Reviewer', 'Review W3 again.'),
      sent('Reviewer', 'And the tests.'),
    ];

    expect(
      activityOf(events).flatMap(e =>
        e.kind === 'said' ? [[e.to, e.text, e.fresh]] : [],
      ),
    ).toEqual([
      ['Reviewer', 'Review W3.', false],
      ['Build', 'Fix what the Reviewer said.', false],
      ['Reviewer', 'Review W3 again.', true],
      ['Reviewer', 'And the tests.', false],
    ]);
  });

  it('says nothing of whom a comment of yours went to', () => {
    const asked = event('Build', 'prompt', {text: 'Try again'});

    expect(activityOf([asked])[0]).not.toHaveProperty('to');
  });

  it('leaves out what the story keeps only for the workflow editor', () => {
    expect(
      activityOf([
        event('tukod', 'workflow_ran', {event: 'item_moved', nodes: ['n1']}),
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
