import type {SessionOptions, ToolCall} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import type {ProjectService} from '../projects/project.service';
import type {SessionService, SessionState} from '../sessions/session.service';
import type {
  GoalService,
  MilestoneService,
  QuestionService,
  TaskService,
  TaskState,
  TestCaseService,
  WorkItemService,
} from '../tasks';
import type {TagService} from '../projects/tag.service';
import {NoWorktreeError} from '../tasks/task.errors';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  NotAWorkItemSessionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
  UnknownColumnError,
} from './board.errors';
import type {BoardService, BoardWorkItem} from './board.service';
import {
  sessionScopes,
  WorkItemSessionService,
} from './work-item-session.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: ['/work/docs'],
  baseBranch: 'dev',
  ...stamped,
};

const task: TaskState = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  goal: '',
  scope: '',
  cancelledAt: null,
  type: 'feat',
  worktreePath: '/wt/TUK-12',
  key: 'TUK-12',
  status: 'in_progress',
  ...stamped,
};

const column = (
  id: string,
  name: string,
  changes: Partial<ColumnRecord> = {},
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  x: 0,
  y: 0,
  kind: 'agent',
  category: 'started',
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
  ...changes,
});

const columns = [
  column('doing', 'In progress', {canEdit: true}),
  column('review', 'Review', {session: 'column'}),
  column('done', 'Done', {kind: 'manual', category: 'done'}),
];

const item = (
  number: number,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `Item ${number}`,
  description: '',
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  approvedAt: null,
  outcome: null,
  pendingTransitionId: null,
  ...stamped,
  ...changes,
});

const session = (
  id: string,
  workItemId: string | null,
  changes: Partial<SessionState> = {},
): SessionState => ({
  id,
  projectId: 'p1',
  workItemId,
  columnId: null,
  agent: 'fake',
  agentSessionId: null,
  status: 'idle',
  queued: [],
  ...stamped,
  ...changes,
});

/** At `second` past 09:00 on 29 November 2026, UTC. */
const at = (second: number) => new Date(Date.UTC(2026, 10, 29, 9, 0, second));

const event = (
  sessionId: string,
  seq: number,
  second: number,
  type: string,
  data: unknown,
): SessionEventRecord => ({
  id: `${sessionId}-${seq}`,
  sessionId,
  seq,
  createdAt: at(second),
  type,
  data,
});

/**
 * Mocks that answer the way the real ones do: TUK-12 has `items` on a board
 * where In progress can change the code, Review can't, and Done is the
 * person's; its work items have `sessions` with `events`. The board tells
 * its watcher the work items as they are, at once and whenever the test
 * says they changed. Turns end when the test says.
 */
function setup({
  items = [item(1), item(2)],
  sessions: initialSessions = [],
  events = [],
  taskChanges = {},
  projectChanges = {},
}: {
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  taskChanges?: Partial<TaskState>;
  projectChanges?: Partial<ProjectRecord>;
} = {}) {
  let saved = [...items];
  let sessions = [...initialSessions];
  const sent: Array<[string, string]> = [];
  const log: Array<[string, string, unknown]> = [];
  const projectService = {
    getProject: vi
      .fn<ProjectService['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(id === 'p1' ? {...project, ...projectChanges} : null),
      ),
    describeProject: vi
      .fn<ProjectService['describeProject']>()
      .mockResolvedValue('# Project: tukod'),
    sessionOptions: vi
      .fn<ProjectService['sessionOptions']>()
      .mockResolvedValue({cwd: '/work/tukod'}),
  };
  const taskService = {
    getTask: vi
      .fn<TaskService['getTask']>()
      .mockImplementation(id =>
        Promise.resolve(id === 't1' ? {...task, ...taskChanges} : null),
      ),
    removeWorktree: vi
      .fn<TaskService['removeWorktree']>()
      .mockResolvedValue('/wt/TUK-12'),
  };
  const workItemRepository = {
    getWorkItem: vi
      .fn<WorkItemRepository['getWorkItem']>()
      .mockImplementation(id =>
        Promise.resolve(saved.find(i => i.id === id) ?? null),
      ),
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          saved.find(i => i.taskId === taskId && i.number === number) ?? null,
        ),
      ),
  };
  let endTurn!: () => void;
  const sessionService = {
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.filter(s => s.workItemId === id)),
      ),
    listEvents: vi
      .fn<SessionService['listEvents']>()
      .mockImplementation(id =>
        Promise.resolve(events.filter(e => e.sessionId === id)),
      ),
    send: vi.fn<SessionService['send']>().mockImplementation((id, text) => {
      sent.push([id, text]);
      return Promise.resolve('end_turn');
    }),
    afterTurn: vi.fn<SessionService['afterTurn']>().mockImplementation(
      () =>
        new Promise(resolve => {
          endTurn = resolve;
        }),
    ),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data) => {
        log.push([sessionId, type, data]);
        return Promise.resolve({
          id: `e${log.length}`,
          sessionId,
          seq: log.length,
          createdAt: new Date(0),
          type,
          data,
        });
      }),
  };
  const watchers = new Set<(items: BoardWorkItem[]) => void>();
  const boardItems = (): BoardWorkItem[] =>
    saved.map(i => ({
      ...i,
      sessions: sessions.filter(s => s.workItemId === i.id),
      failure: null,
      tests: {passed: 0, total: 0},
    }));
  const boardService = {
    currentSession: vi
      .fn<BoardService['currentSession']>()
      .mockImplementation(id => {
        const found = sessions.filter(s => s.workItemId === id).at(-1);
        return found ? Promise.resolve(found) : Promise.reject(new Error(id));
      }),
    watchBoard: vi
      .fn<BoardService['watchBoard']>()
      .mockImplementation((_, watcher) => {
        watchers.add(watcher);
        queueMicrotask(() => {
          if (watchers.has(watcher)) watcher(boardItems());
        });
        return () => watchers.delete(watcher);
      }),
  };
  const textServices = {
    questionService: {
      listQuestions: vi
        .fn<QuestionService['listQuestions']>()
        .mockResolvedValue([]),
    },
    milestoneService: {
      listMilestones: vi
        .fn<MilestoneService['listMilestones']>()
        .mockResolvedValue([]),
    },
    goalService: {
      listGoals: vi.fn<GoalService['listGoals']>().mockResolvedValue([]),
    },
    workItemService: {
      listWorkItems: vi
        .fn<WorkItemService['listWorkItems']>()
        .mockImplementation(() => Promise.resolve(saved)),
    },
    workflowService: {
      listBoardColumns: vi
        .fn<WorkflowService['listBoardColumns']>()
        .mockResolvedValue(columns),
      getBoard: vi.fn<WorkflowService['getBoard']>().mockResolvedValue({
        workflow: {id: 'board', name: 'Board', taskId: 't1', ...stamped},
        columns,
        transitions: [
          {
            id: 'approve',
            workflowId: 'board',
            fromColumnId: 'review',
            toColumnId: 'done',
            name: 'Approve',
            trigger: 'manual',
            prompt: '',
            formLabel: null,
            before: [],
            after: [],
            ...stamped,
          },
        ],
      }),
    },
    testCaseService: {
      listTestCases: vi
        .fn<TestCaseService['listTestCases']>()
        .mockImplementation((_, number) =>
          Promise.resolve(
            number === 1
              ? [
                  {
                    id: 'tc1',
                    workItemId: 'w1',
                    number: 1,
                    text: 'Saving a fact',
                    expected: 'It is kept',
                    status: 'untested' as const,
                    note: null,
                    ...stamped,
                  },
                ]
              : [],
          ),
        ),
    },
    tagService: {
      listTags: vi.fn<TagService['listTags']>().mockResolvedValue([]),
    },
  };
  // WorkItemSessionService only uses these methods, so only those are mocked.
  const service = new WorkItemSessionService({
    projectService: projectService as unknown as ProjectService,
    taskService: taskService as unknown as TaskService,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    boardService: boardService as unknown as BoardService,
    questionService: textServices.questionService as unknown as QuestionService,
    milestoneService:
      textServices.milestoneService as unknown as MilestoneService,
    goalService: textServices.goalService as unknown as GoalService,
    workItemService: textServices.workItemService as unknown as WorkItemService,
    workflowService: textServices.workflowService as unknown as WorkflowService,
    testCaseService: textServices.testCaseService as unknown as TestCaseService,
    tagService: textServices.tagService as unknown as TagService,
  });
  return {
    service,
    projectService,
    taskService,
    sessionService,
    boardService,
    sent,
    log,
    watchers,
    endTurn: () => endTurn(),
    moveTo: (number: number, columnId: string) => {
      saved = saved.map(i => (i.number === number ? {...i, columnId} : i));
    },
    /** Changes the work items and their sessions, and tells the board's watchers. */
    change: (
      next: {items?: WorkItemRecord[]; sessions?: SessionState[]} = {},
    ) => {
      saved = next.items ?? saved;
      sessions = next.sessions ?? sessions;
      for (const watcher of watchers) watcher(boardItems());
    },
  };
}

const record = (workItemId: string | null): SessionRecord => ({
  id: 's1',
  projectId: 'p1',
  workItemId,
  columnId: null,
  agent: 'fake',
  agentSessionId: null,
  ...stamped,
});

const edit = {toolCall: {kind: 'edit'} as ToolCall};
const read = {toolCall: {kind: 'read'} as ToolCall};

afterEach(() => {
  vi.useRealTimers();
});

describe('sessionOptions', () => {
  it("starts in the task's worktree, reaching the project's folders, told who it is, who it shares the worktree with, and the project, the task and the work item", async () => {
    const {service} = setup();

    const options = await service.sessionOptions(record('w1'));

    expect(options.cwd).toBe('/wt/TUK-12');
    expect(options.additionalDirectories).toEqual([
      '/work/tukod',
      '/work/docs',
    ]);
    const text = options.systemPrompt?.text ?? '';
    expect(options.systemPrompt?.mode).toBe('append');
    expect(text).toMatch(
      /^You are an agent in tukod working on W1 of the task TUK-12, "Sessions", in the project "tukod"\.\nYou work in \/wt\/TUK-12: the task's worktree, a copy of the project's repo made for this task\. You can also reach the project's own folder, \/work\/tukod, and \/work\/docs\.\nThe agents of the task's other work items work in the same worktree, maybe at the same time as you\. If something odd happens, .+ see what their agents are doing with get_work_item_events before going on, and tell them with send_to_work_item\.\ntukod makes no branches or commits, and merges nothing: do those the way the project's rules say\. Once the task's work is merged, call task_merged: the worktree is removed when your turn ends, and its branches stay\.\n/,
    );
    expect(text).toContain('\n\n# Project: tukod\n\n# Task TUK-12: Sessions\n');
    expect(text).toMatch(
      /\n\n# Your work item: W1 of TUK-12\nTitle: Item 1\nDescription: None\.\nColumn: In progress \(you can change the code\)\nAgent: none yet\nOutcome so far: None yet\.\n\n## Test cases\n- T1: Saving a fact Expected: It is kept \[untested\]$/,
    );
    expect(options.tools?.map(t => t.name)).toEqual([
      'get_task',
      'get_work_item',
      'finish_work_item',
      'set_test_result',
      'ask_question',
      'get_work_item_events',
      'wait_for_work_item',
      'send_to_work_item',
      'task_merged',
    ]);
  });

  it("reaches only the project's own folder when it has no others", async () => {
    const {service} = setup({projectChanges: {folders: []}});

    const options = await service.sessionOptions(record('w1'));

    expect(options.additionalDirectories).toEqual(['/work/tukod']);
    expect(options.systemPrompt?.text).toContain(
      "You can also reach the project's own folder, /work/tukod.\n",
    );
  });

  it("won't start once the task's worktree was removed", async () => {
    const {service} = setup({taskChanges: {worktreePath: null}});

    await expect(service.sessionOptions(record('w1'))).rejects.toStrictEqual(
      new NoWorktreeError('TUK-12'),
    );
  });

  it('lets the agent do anything while its column can change the code, and only read elsewhere, as the column is when it asks', async () => {
    const {service, moveTo} = setup();
    const {canUseTool} = (await service.sessionOptions(
      record('w1'),
    )) as Required<SessionOptions>;

    expect(await canUseTool(edit)).toBe('allow');
    moveTo(1, 'review');
    expect(await canUseTool(edit)).toBe('reject');
    expect(await canUseTool(read)).toBe('allow');
  });

  it("refuses a project's chat", async () => {
    const {service} = setup();

    await expect(service.sessionOptions(record(null))).rejects.toStrictEqual(
      new NotAWorkItemSessionError('s1'),
    );
  });
});

describe('describeWorkItem', () => {
  it("describes another of the task's work items: where it is, what its agent is doing, a move it waits to make", async () => {
    const {service} = setup({
      items: [
        item(1),
        item(2, {
          columnId: 'review',
          outcome: 'Reviewed',
          pendingTransitionId: 'approve',
        }),
      ],
      sessions: [session('s2', 'w2', {status: 'working'})],
    });

    expect(await service.describeWorkItem('w1', 2)).toBe(
      [
        '# W2 of TUK-12',
        'Title: Item 2',
        'Description: None.',
        'Column: Review (its agent can only read)',
        'Agent: working',
        `Moving: along "Approve", once its agent's turn ends.`,
        'Outcome so far: Reviewed',
        '',
        '## Test cases',
        'None yet.',
      ].join('\n'),
    );
    expect(await service.describeWorkItem('w1', 1)).toMatch(
      /^# Your work item: W1 of TUK-12\n/,
    );
  });

  it("says what its agents are doing, and who works a column the person's", async () => {
    const {service} = setup({
      items: [item(1), item(2), item(3), item(4, {columnId: 'done'}), item(5)],
      sessions: [
        session('a', 'w2'),
        session('b', 'w3', {status: 'waiting'}),
        session('c', 'w3', {status: 'working'}),
        session('d', 'w4'),
        session('e', 'w5', {queued: ['Next']}),
      ],
    });
    const agentOf = async (number: number) =>
      (await service.describeWorkItem('w1', number))
        .split('\n')
        .find(line => line.startsWith('Agent: '));

    expect(await agentOf(1)).toBe('Agent: none yet');
    expect(await agentOf(2)).toBe('Agent: idle');
    expect(await agentOf(3)).toBe('Agent: waiting for the person to answer');
    expect(await agentOf(5)).toBe('Agent: working');
    expect(await service.describeWorkItem('w1', 4)).toContain(
      'Column: Done (worked by the person; its agent can only read)',
    );
  });

  it('refuses a work item the task lacks', async () => {
    const {service} = setup();

    await expect(service.describeWorkItem('w1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
  });
});

describe('getWorkItemEvents', () => {
  const story = [
    event('s1', 1, 10, 'moved', {
      transition: 'Start',
      from: 'Todo',
      to: 'In progress',
      by: 'person',
    }),
    event('s1', 2, 20, 'prompt', {text: 'Build\n\nit.'}),
    event('s1', 3, 30, 'thought', {text: 'Hmm'}),
    event('s1', 4, 31, 'usage', {used: 10}),
    event('s1', 5, 40, 'tool_call', {toolCallId: 'c1', title: 'Write a.ts'}),
    event('s1', 6, 41, 'tool_update', {toolCallId: 'c1', status: 'pending'}),
    event('s1', 7, 42, 'tool_update', {toolCallId: 'c1', status: 'completed'}),
    event('s1', 8, 50, 'message', {text: 'x'.repeat(600)}),
    event('s1', 9, 60, 'check_ran', {
      command: 'vp test',
      folder: '/wt/TUK-12',
      exitCode: 1,
      timedOut: false,
      output: '1 failed\n',
    }),
    event('s1', 10, 70, 'move_refused', {
      transition: 'Finish',
      action: 'run_check',
      message: 'It failed.',
    }),
    event('s2', 1, 65, 'failed', {message: 'The agent stopped.'}),
    event('s2', 2, 70, 'permission_asked', {
      toolCallId: 'c2',
      toolCall: {id: 'c2', title: 'rm -rf build'},
    }),
    event('s2', 3, 71, 'permission', {toolCallId: 'c2', decision: 'reject'}),
    event('s1', 11, 80, 'finished', {outcome: 'Done'}),
    event('s1', 12, 90, 'check_ran', {
      command: 'vp test',
      exitCode: null,
      timedOut: true,
      output: '',
    }),
    event('s1', 13, 95, 'worktree_removed', {path: '/wt/TUK-12'}),
    event('s1', 14, 99, 'stop', {stopReason: 'end_turn'}),
    event('s1', 15, 100, 'mystery', {a: 1}),
    event('s1', 16, 101, 'question_asked', {
      number: 2,
      text: 'Which table?',
      options: [],
      multiple: false,
    }),
    event('s1', 17, 102, 'question_answered', {number: 2, answer: 'facts'}),
  ];

  it("tells a work item's story whole, numbered in order across its sessions, saying which each part is in", async () => {
    const {service} = setup({
      sessions: [
        session('s1', 'w2'),
        session('s2', 'w2', {columnId: 'review'}),
      ],
      events: story,
    });

    expect(await service.getWorkItemEvents('t1', 2)).toBe(
      [
        'Events 1–18 of 18 of W2:',
        '1. 2026-11-29 09:00:10Z [own session] moved from "Todo" to "In progress" along "Start", by person',
        '2. 2026-11-29 09:00:20Z [own session] told: Build\n\nit.',
        '3. 2026-11-29 09:00:30Z [own session] agent thought: Hmm',
        '4. 2026-11-29 09:00:40Z [own session] tool: Write a.ts',
        '5. 2026-11-29 09:00:42Z [own session] tool completed: Write a.ts',
        `6. 2026-11-29 09:00:50Z [own session] agent: ${'x'.repeat(600)}`,
        '7. 2026-11-29 09:01:00Z [own session] check `vp test` failed with exit code 1. Its output:\n1 failed',
        '8. 2026-11-29 09:01:05Z [Review session] turn failed: The agent stopped.',
        '9. 2026-11-29 09:01:10Z [own session] "Finish" refused it: It failed.',
        '10. 2026-11-29 09:01:10Z [Review session] asked the person to allow: rm -rf build',
        '11. 2026-11-29 09:01:11Z [Review session] permission reject: rm -rf build',
        '12. 2026-11-29 09:01:20Z [own session] finished: Done',
        '13. 2026-11-29 09:01:30Z [own session] check `vp test` took too long',
        "14. 2026-11-29 09:01:35Z [own session] the task's worktree at /wt/TUK-12 was removed",
        '15. 2026-11-29 09:01:39Z [own session] turn ended: end_turn',
        '16. 2026-11-29 09:01:40Z [own session] mystery: {"a":1}',
        '17. 2026-11-29 09:01:41Z [own session] asked Q2: Which table?',
        '18. 2026-11-29 09:01:42Z [own session] Q2 answered: facts',
      ].join('\n'),
    );
  });

  it('gives the last 50 with no range, 50 from one end, or the range asked for', async () => {
    const many = Array.from({length: 60}, (_, n) =>
      event('s1', n + 1, n, 'prompt', {text: `p${n + 1}`}),
    );
    const {service} = setup({sessions: [session('s1', 'w2')], events: many});
    const numbers = async (range: {from?: number; to?: number}) => {
      const [header, ...lines] = (
        await service.getWorkItemEvents('t1', 2, range)
      ).split('\n');
      return {
        header,
        first: lines[0]?.split('.')[0],
        last: lines.at(-1)?.split('.')[0],
        count: lines.length,
      };
    };

    expect(await numbers({})).toEqual({
      header: 'Events 11–60 of 60 of W2:',
      first: '11',
      last: '60',
      count: 50,
    });
    expect(await numbers({from: 5})).toMatchObject({
      header: 'Events 5–54 of 60 of W2:',
      count: 50,
    });
    expect(await numbers({to: 20})).toMatchObject({
      header: 'Events 1–20 of 60 of W2:',
      count: 20,
    });
    expect(await numbers({from: 3, to: 4})).toEqual({
      header: 'Events 3–4 of 60 of W2:',
      first: '3',
      last: '4',
      count: 2,
    });
    expect(await numbers({from: 55, to: 99})).toMatchObject({
      header: 'Events 55–60 of 60 of W2:',
      count: 6,
    });
    expect(
      await service.getWorkItemEvents('t1', 2, {from: 3, to: 4}),
    ).toContain('\n3. 2026-11-29 09:00:02Z [own session] told: p3\n');
    expect(await service.getWorkItemEvents('t1', 2, {from: 70})).toBe(
      'W2 has 60 events, none of them in that range.',
    );
  });

  it('says when nothing has happened yet, and refuses a work item the task lacks', async () => {
    const {service} = setup();

    expect(await service.getWorkItemEvents('t1', 2)).toBe(
      'W2 has no events yet.',
    );
    await expect(service.getWorkItemEvents('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
  });
});

describe('sendToWorkItem', () => {
  it("sends it to the session the other work item's agent works in now, saying who it is from", async () => {
    const {service, sent, boardService} = setup({
      sessions: [session('s1', 'w2'), session('s2', 'w2')],
    });

    await service.sendToWorkItem('w1', 2, ' Renamed the table. ');

    expect(boardService.currentSession).toHaveBeenCalledWith('w2');
    expect(sent).toEqual([
      ['s2', 'A message from the agent working on W1:\n\nRenamed the table.'],
    ]);
  });

  it('refuses its own work item, one with no agent yet, or one the task lacks', async () => {
    const {service, sent} = setup();

    await expect(service.sendToWorkItem('w1', 1, 'x')).rejects.toStrictEqual(
      new OwnWorkItemError(1),
    );
    await expect(service.sendToWorkItem('w1', 2, 'x')).rejects.toStrictEqual(
      new NoWorkItemSessionError(2),
    );
    await expect(service.sendToWorkItem('w1', 9, 'x')).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(sent).toEqual([]);
  });
});

describe('waitForWorkItem', () => {
  it('waits until its agent is idle with no move waiting, then stops watching', async () => {
    const working = session('s2', 'w2', {status: 'working'});
    const {service, change, watchers} = setup({sessions: [working]});

    let said: string | null = null;
    const waiting = service.waitForWorkItem('w1', 2).then(text => {
      said = text;
    });
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({items: [item(1), item(2, {pendingTransitionId: 'approve'})]});
    change({sessions: [{...working, status: 'idle'}]});
    await Promise.resolve();
    expect(said).toBeNull();
    change({items: [item(1), item(2, {columnId: 'review'})]});
    await waiting;

    expect(said).toBe('W2\'s agent is idle now, in "Review".');
    expect(watchers.size).toBe(0);
  });

  it('is idle at once for a work item no agent has worked on', async () => {
    const {service} = setup();

    expect(await service.waitForWorkItem('w1', 2)).toBe(
      'W2\'s agent is idle now, in "In progress".',
    );
  });

  it('waits until it is in the column named, whatever its case', async () => {
    const {service, change, watchers} = setup();

    const waiting = service.waitForWorkItem('w1', 2, ' review ');
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({items: [item(1), item(2, {columnId: 'review'})]});

    expect(await waiting).toBe('W2 is in "Review" now.');
  });

  it('gives up after the time it waits, saying where the work item is', async () => {
    vi.useFakeTimers();
    const {service, watchers} = setup({
      sessions: [session('s2', 'w2', {status: 'working'})],
    });

    const idle = service.waitForWorkItem('w1', 2, undefined, 10);
    const column = service.waitForWorkItem('w1', 2, 'Done', 10);
    await vi.waitFor(() => expect(watchers.size).toBe(2));
    await vi.advanceTimersByTimeAsync(10 * 60_000);

    expect(await idle).toBe(
      'W2\'s agent is still working after 10 minutes, in "In progress".',
    );
    expect(await column).toBe('W2 is still in "In progress" after 10 minutes.');
    expect(watchers.size).toBe(0);
  });

  it('says when the work item is removed while it waits', async () => {
    const {service, change, watchers} = setup({
      sessions: [session('s2', 'w2', {status: 'working'})],
    });

    const waiting = service.waitForWorkItem('w1', 2);
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({items: [item(1)]});

    expect(await waiting).toBe('W2 was removed.');
  });

  it('refuses its own work item, a column the board lacks, or a work item the task lacks', async () => {
    const {service, watchers} = setup();

    await expect(service.waitForWorkItem('w1', 1)).rejects.toStrictEqual(
      new OwnWorkItemError(1),
    );
    await expect(
      service.waitForWorkItem('w1', 2, 'Shipped'),
    ).rejects.toStrictEqual(
      new UnknownColumnError('Shipped', ['In progress', 'Review', 'Done']),
    );
    await expect(service.waitForWorkItem('w1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(watchers.size).toBe(0);
  });
});

describe('taskMerged', () => {
  it("removes the task's worktree once the turn ends, and logs it", async () => {
    const {service, taskService, log, endTurn} = setup();

    expect(await service.taskMerged('s1', 'w1')).toBe('/wt/TUK-12');
    expect(taskService.removeWorktree).not.toHaveBeenCalled();
    endTurn();

    await vi.waitFor(() =>
      expect(log).toEqual([['s1', 'worktree_removed', {path: '/wt/TUK-12'}]]),
    );
    expect(taskService.removeWorktree).toHaveBeenCalledWith('t1');
  });

  it("logs why the worktree couldn't be removed", async () => {
    const {service, taskService, log, endTurn} = setup();
    taskService.removeWorktree.mockRejectedValue(new Error('It is locked.'));

    await service.taskMerged('s1', 'w1');
    endTurn();

    await vi.waitFor(() =>
      expect(log).toEqual([
        ['s1', 'worktree_not_removed', {message: 'It is locked.'}],
      ]),
    );
  });

  it('refuses a task whose worktree is gone already', async () => {
    const {service, sessionService} = setup({
      taskChanges: {worktreePath: null},
    });

    await expect(service.taskMerged('s1', 'w1')).rejects.toStrictEqual(
      new NoWorktreeError('TUK-12'),
    );
    expect(sessionService.afterTurn).not.toHaveBeenCalled();
  });
});

describe('sessionScopes', () => {
  it("gives a work item's session its options, and any other its project's, asking for the services each time", async () => {
    const {service, projectService} = setup();
    const services = vi.fn<
      () => {
        projectService: ProjectService;
        workItemSessionService: WorkItemSessionService;
      }
    >(() => ({
      projectService: projectService as unknown as ProjectService,
      workItemSessionService: service,
    }));
    const scopes = sessionScopes(services);
    expect(services).not.toHaveBeenCalled();

    expect(await scopes.sessionOptions(record(null))).toEqual({
      cwd: '/work/tukod',
    });
    expect(projectService.sessionOptions).toHaveBeenCalledWith('p1', 's1');
    expect((await scopes.sessionOptions(record('w1'))).cwd).toBe('/wt/TUK-12');
    expect(services).toHaveBeenCalledTimes(2);
  });
});
