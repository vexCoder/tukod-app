import {describe, expect, it} from 'vite-plus/test';
import type {
  Attention,
  BoardTask,
  SessionStatus,
  WorkflowAgent,
  WorkItem,
} from '@/lib/api';
import {
  agentSession,
  boardColumn,
  boardTask,
  taskAgent,
} from '../../testing/records';
import {
  type BoardFilters,
  type CardStatus,
  NO_FILTERS,
} from '@/stores/task-filters';
import {
  CARD_STATUSES,
  cardLineOf,
  cardsByColumn,
  cardStatusOf,
  changedAt,
  archivedTasks,
  changedTasks,
  firstColumn,
  isWorking,
  itemsDone,
  nextKey,
  openTasks,
  passes,
  refusalWords,
  shownColumns,
  statusWord,
  tasksByColumn,
  workingNames,
} from './board';

const COLUMNS = [
  boardColumn('todo', 'unstarted'),
  boardColumn('doing', 'started'),
  boardColumn('review', 'started'),
  boardColumn('done', 'done'),
];

const agent = (id: string, name: string): WorkflowAgent => ({
  id,
  workflowId: 'wf',
  name,
  position: 1,
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  createdAt: new Date(0),
  updatedAt: new Date(0),
});

const AGENTS = [
  agent('agent-build', 'Build'),
  agent('agent-review', 'Reviewer'),
];

const AT = new Date('2026-12-22T09:30:00Z');

const waits = (kind: Attention['kind'], message: string): Attention => ({
  kind,
  message,
  at: AT,
});

/** W`number` as its task's card counts it. */
const item = (number: number, status: WorkItem['status'], title = '') => ({
  number,
  title,
  status,
});

/** Build's sessions, one in each state given. */
const sessions = (...statuses: SessionStatus[]) =>
  statuses.map((status, at) => agentSession(`s${at}`, status));

describe('cardsByColumn', () => {
  it('puts each task’s card in its column, in their order, and every column in', () => {
    expect(
      cardsByColumn(COLUMNS, [
        boardTask(4, {columnId: 'todo'}),
        boardTask(6, {columnId: 'todo'}),
        boardTask(3, {columnId: 'doing'}),
        boardTask(9, {columnId: null}),
      ]),
    ).toEqual({
      todo: ['task-4', 'task-6'],
      doing: ['task-3'],
      review: [],
      done: [],
    });
  });
});

describe('tasksByColumn', () => {
  it('groups the tasks in the columns’ order, leaving out a column with none', () => {
    const one = boardTask(1, {columnId: 'review'});
    const two = boardTask(2, {columnId: 'todo'});
    const three = boardTask(3, {columnId: 'review'});

    const groups = tasksByColumn(COLUMNS, [one, two, three]);

    expect(groups).toEqual([
      {column: COLUMNS[0], tasks: [two]},
      {column: COLUMNS[2], tasks: [one, three]},
    ]);
  });
});

describe('openTasks', () => {
  it('counts the tasks neither in a done column, cancelled nor archived', () => {
    expect(
      openTasks(COLUMNS, [
        boardTask(1, {columnId: 'todo'}),
        boardTask(2, {columnId: 'review'}),
        boardTask(3, {columnId: 'done'}),
        boardTask(4, {columnId: 'todo', cancelledAt: AT}),
        boardTask(5, {columnId: null}),
        boardTask(6, {columnId: 'todo', archivedAt: AT}),
      ]),
    ).toBe(3);
  });
});

describe('changedAt', () => {
  const later = (minutes: number) => new Date(AT.getTime() + minutes * 60_000);

  it('is when the task, one of its agents or what it waits on changed last', () => {
    const task = {updatedAt: AT, sessions: [], attention: null};
    const session = agentSession('s1', 'idle', {updatedAt: later(5)});

    expect(changedAt(task)).toEqual(AT);
    expect(changedAt({...task, sessions: [session]})).toEqual(later(5));
    expect(
      changedAt({
        ...task,
        sessions: [session],
        attention: {kind: 'question', message: 'Which?', at: later(9)},
      }),
    ).toEqual(later(9));
  });
});

describe('firstColumn', () => {
  it('is the first not started one, wherever it is on the board', () => {
    const board = [
      boardColumn('doing', 'started'),
      boardColumn('backlog', 'unstarted'),
      boardColumn('todo', 'unstarted'),
    ];

    expect(firstColumn(board)?.id).toBe('backlog');
  });

  it('is the board’s first when none is not started, and none without columns', () => {
    expect(firstColumn(COLUMNS.slice(1))?.id).toBe('doing');
    expect(firstColumn([])).toBeUndefined();
  });
});

describe('archivedTasks', () => {
  const day = (n: number) => new Date(AT.getTime() + n * 86_400_000);
  const tasks = [
    boardTask(1, {archivedAt: day(1), type: 'fix'}),
    boardTask(2, {}),
    boardTask(3, {archivedAt: day(3), type: 'feat'}),
    boardTask(4, {archivedAt: day(2), type: 'fix', cancelledAt: AT}),
  ];
  const numbers = (filters: Partial<BoardFilters> = {}) =>
    archivedTasks(tasks, {...NO_FILTERS, ...filters}).map(t => t.number);

  it('is only those, the newest first', () => {
    expect(numbers()).toEqual([3, 4, 1]);
  });

  it('keeps to the types picked, and is none while a column or a status is', () => {
    expect(numbers({types: ['fix']})).toEqual([4, 1]);
    expect(numbers({columns: ['done']})).toEqual([]);
    expect(numbers({statuses: ['cancelled']})).toEqual([]);
  });
});

describe('refusalWords', () => {
  it('says a refused move on the column, the card and the toast', () => {
    expect(refusalWords('TUK-4', 'In progress', '3 at a time')).toEqual({
      chip: 'Won’t take TUK-4: 3 at a time',
      line: 'Move to In progress refused: 3 at a time',
      toast: 'TUK-4 can’t move to In progress: 3 at a time.',
    });
  });

  it('trims the reason, and doesn’t stop the toast twice', () => {
    expect(
      refusalWords('TUK-2', 'Review', '  it takes 3 tasks at a time.  ').toast,
    ).toBe('TUK-2 can’t move to Review: it takes 3 tasks at a time.');
  });
});

describe('isWorking', () => {
  it('is so while any of the task’s agents is on a turn', () => {
    expect(isWorking({sessions: sessions('idle', 'working')})).toBe(true);
    expect(isWorking({sessions: sessions('idle', 'waiting')})).toBe(false);
    expect(isWorking({sessions: []})).toBe(false);
  });
});

describe('workingNames', () => {
  it('names the agents working for the task, once each, oldest first', () => {
    const task = {
      sessions: [
        agentSession('s1', 'idle'),
        agentSession('s2', 'working', {agentId: 'agent-review'}),
        agentSession('s3', 'working'),
        agentSession('s4', 'working', {agentId: 'agent-review'}),
      ],
    };

    expect(workingNames(task, AGENTS)).toEqual(['Reviewer', 'Build']);
  });

  it('names none while none works, and an agent it can’t find as such', () => {
    expect(workingNames({sessions: sessions('waiting')}, AGENTS)).toEqual([]);
    expect(
      workingNames(
        {sessions: [agentSession('s1', 'working', {agentId: 'gone'})]},
        AGENTS,
      ),
    ).toEqual(['An agent']);
  });
});

describe('cardLineOf', () => {
  const build = taskAgent();
  const reviewer = taskAgent({id: 'agent-review', name: 'Reviewer'});
  const through = taskAgent({running: false, why: 'finished'});

  it('says nothing while nothing waits and nobody runs', () => {
    expect(
      cardLineOf(
        boardTask(1, {
          agents: [through],
          workItems: [item(1, 'done'), item(2, 'todo')],
        }),
      ),
    ).toBeNull();
  });

  it('says a move just refused before anything else', () => {
    const task = boardTask(1, {
      agents: [build],
      attention: waits('question', 'Which scopes?'),
    });

    expect(
      cardLineOf(task, {
        text: 'Move to In progress refused: 3 at a time',
        id: 'refused-1',
      }),
    ).toEqual({
      tone: 'failed',
      about: 'refused',
      text: 'Move to In progress refused: 3 at a time',
      id: 'refused-1',
    });
  });

  it('says it is being archived or deleted before what waits, and why it couldn’t be', () => {
    const attention = waits('question', 'Which scopes?');
    const lineOf = (cleaning: BoardTask['cleaning']) =>
      cardLineOf(boardTask(1, {agents: [build], attention, cleaning}));

    expect(lineOf({kind: 'archive', error: null})).toMatchObject({
      tone: 'quiet',
      about: 'going',
      text: 'Archiving',
    });
    expect(lineOf({kind: 'delete', error: null})).toMatchObject({
      text: 'Deleting',
    });
    expect(lineOf({kind: 'delete', error: 'In use.'})).toMatchObject({
      tone: 'failed',
      about: 'not_gone',
      text: 'Not deleted: In use.',
    });
  });

  it.each(['question', 'permission'] as const)(
    'says it needs you for a %s, before who runs',
    kind => {
      expect(
        cardLineOf(
          boardTask(1, {
            agents: [build],
            attention: waits(kind, 'Which scopes?'),
          }),
        ),
      ).toEqual({
        tone: 'needs-you',
        about: kind,
        text: 'Needs you: Which scopes?',
        id: `${kind}-${AT.getTime()}`,
      });
    },
  );

  it.each([
    ['stopped', 'quiet', 'Build stopped by you'],
    ['told', 'quiet', 'Build paused: you told it to wait'],
    ['failed', 'failed', 'Build failed: no internet'],
  ] as const)(
    'says an agent stopped (%s), in %s, with that agent to continue',
    (why, tone, text) => {
      const stopped = taskAgent({running: false, why, canContinue: true});
      const held = {
        nodeId: null,
        agentId: stopped.id,
        text: 'Do it.',
        at: AT.toISOString(),
      };

      expect(
        cardLineOf(
          boardTask(1, {
            agents: [{...reviewer, running: false, why: 'question'}, stopped],
            heldSends: [
              {...held, agentId: reviewer.id, why: 'waits'},
              {...held, why},
            ],
            attention: waits('stopped', text),
          }),
        ),
      ).toEqual({
        tone,
        about: 'stopped',
        text,
        id: `stopped-${AT.getTime()}`,
        agent: stopped,
      });
    },
  );

  it('says why a move of it was refused in red, as it is', () => {
    expect(
      cardLineOf(
        boardTask(1, {
          attention: waits(
            'refused',
            'Not moved to Review. Finish first: W2 Token refresh',
          ),
        }),
      ),
    ).toEqual({
      tone: 'failed',
      about: 'refused',
      text: 'Not moved to Review. Finish first: W2 Token refresh',
      id: `refused-${AT.getTime()}`,
    });
  });

  it('names the work item being done while its agent runs, with that agent to stop', () => {
    expect(
      cardLineOf(
        boardTask(1, {
          agents: [through, reviewer],
          workItems: [
            item(1, 'done', 'Google client'),
            item(2, 'active', 'Token refresh'),
            item(3, 'todo', 'Settings'),
          ],
        }),
      ),
    ).toEqual({
      tone: 'working',
      about: 'working',
      of: 'W2',
      text: 'Token refresh',
      id: 'item-2',
      agent: reviewer,
    });
  });

  it('names who runs when no work item is being done', () => {
    expect(
      cardLineOf(
        boardTask(1, {agents: [reviewer], workItems: [item(1, 'done')]}),
      ),
    ).toEqual({
      tone: 'working',
      about: 'working',
      text: 'Reviewer is working',
      id: 'works-agent-review',
      agent: reviewer,
    });
  });
});

describe('itemsDone', () => {
  it('counts the done work items of all it has', () => {
    expect(
      itemsDone({
        workItems: [item(1, 'done'), item(2, 'active'), item(3, 'todo')],
      }),
    ).toEqual({done: 1, total: 3});
  });

  it('is nothing for a task with no work items', () => {
    expect(itemsDone({workItems: []})).toBeUndefined();
  });
});

describe('cardStatusOf', () => {
  const question = waits('question', 'Which scopes?');

  it('says a closed task is closed before anything else', () => {
    const busy = {state: 'working' as const, attention: question};

    expect(
      cardStatusOf(boardTask(1, {...busy, cancelledAt: AT, archivedAt: AT})),
    ).toBe('archived');
    expect(cardStatusOf(boardTask(1, {...busy, cancelledAt: AT}))).toBe(
      'cancelled',
    );
  });

  it('says what an open one is doing, waiting on you when its plan asks', () => {
    for (const state of ['working', 'waiting', 'paused', 'idle'] as const) {
      expect(cardStatusOf(boardTask(1, {state}))).toBe(state);
    }
    const statusWith = (kind: Attention['kind'], state: 'idle' | 'paused') =>
      cardStatusOf(boardTask(1, {state, attention: waits(kind, 'It…')}));

    expect(statusWith('question', 'idle')).toBe('waiting');
    expect(statusWith('refused', 'idle')).toBe('idle');
    expect(statusWith('stopped', 'paused')).toBe('paused');
  });
});

describe('statusWord', () => {
  it('is its status in a word', () => {
    expect(statusWord(boardTask(1, {state: 'paused'}))).toBe('Paused');
    expect(statusWord(boardTask(1, {archivedAt: AT}))).toBe('Archived');
  });
});

describe('passes', () => {
  const idle = boardTask(1, {type: 'fix'});
  const working = boardTask(2, {type: 'fix', state: 'working'});
  const cancelled = boardTask(3, {type: 'fix', cancelledAt: AT});

  it('passes every card with no filters, but a cancelled one', () => {
    expect(passes(idle, NO_FILTERS)).toBe(true);
    expect(passes(boardTask(4, {columnId: 'done'}), NO_FILTERS)).toBe(true);
    expect(passes(cancelled, NO_FILTERS)).toBe(false);
  });

  it('passes a card of any of the types picked', () => {
    expect(passes(idle, {...NO_FILTERS, types: ['feat', 'fix']})).toBe(true);
    expect(passes(idle, {...NO_FILTERS, types: ['feat']})).toBe(false);
  });

  it('passes a card with any of the statuses picked, a cancelled one too', () => {
    const statuses: CardStatus[] = ['working', 'cancelled'];

    expect(passes(working, {...NO_FILTERS, statuses})).toBe(true);
    expect(passes(cancelled, {...NO_FILTERS, statuses})).toBe(true);
    expect(passes(idle, {...NO_FILTERS, statuses})).toBe(false);
  });

  it('passes only a card every filter passes', () => {
    expect(
      passes(working, {columns: [], types: ['fix'], statuses: ['idle']}),
    ).toBe(false);
    expect(
      passes(working, {columns: [], types: ['feat'], statuses: ['working']}),
    ).toBe(false);
  });

  it('leaves the columns to what shows of the board', () => {
    expect(passes(idle, {...NO_FILTERS, columns: ['done']})).toBe(true);
  });
});

describe('CARD_STATUSES', () => {
  it('offers each status a card can have, once', () => {
    expect(CARD_STATUSES).toEqual([
      {value: 'working', label: 'Working'},
      {value: 'waiting', label: 'Waiting'},
      {value: 'paused', label: 'Paused'},
      {value: 'idle', label: 'Idle'},
      {value: 'cancelled', label: 'Cancelled'},
    ]);
  });
});

describe('shownColumns', () => {
  it('shows the columns picked, in the board’s order, or all of them', () => {
    expect(
      shownColumns(COLUMNS, {columns: ['done', 'todo']}).map(c => c.id),
    ).toEqual(['todo', 'done']);
    expect(shownColumns(COLUMNS, {columns: []}).map(c => c.id)).toEqual([
      'todo',
      'doing',
      'review',
      'done',
    ]);
  });
});

describe('nextKey', () => {
  it('is one past the project’s highest number, and 1 for its first', () => {
    expect(nextKey('TUK', [{number: 3}, {number: 12}, {number: 7}])).toBe(
      'TUK-13',
    );
    expect(nextKey('TUK', [])).toBe('TUK-1');
  });
});

describe('changedTasks', () => {
  it('names the tasks that came, say something else, or went', () => {
    const same = boardTask(1);
    const before = [same, boardTask(2, {columnId: 'todo'}), boardTask(3)];
    const after = [
      boardTask(1),
      boardTask(2, {columnId: 'doing'}),
      boardTask(4),
    ];

    expect(changedTasks(before, after)).toEqual(['task-2', 'task-4', 'task-3']);
  });

  it('names none when they say the same, and all of them the first time', () => {
    expect(changedTasks([boardTask(1)], [boardTask(1)])).toEqual([]);
    expect(changedTasks(undefined, [boardTask(1), boardTask(2)])).toEqual([
      'task-1',
      'task-2',
    ]);
  });
});
