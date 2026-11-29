import type {SessionOptions, ToolCall} from '@tukod/infra-agent';
import type {
  ColumnRecord,
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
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
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkflowService} from '../workflows/workflow.service';
import {
  NotAWorkItemSessionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
} from './board.errors';
import type {BoardService} from './board.service';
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
  key: 'TUK-12',
  status: 'in_progress',
  ...stamped,
};

const column = (id: string, canEdit: boolean): ColumnRecord => ({
  id,
  workflowId: 'board',
  name: id === 'doing' ? 'In progress' : 'Review',
  position: 1,
  x: 0,
  y: 0,
  kind: 'agent',
  category: 'started',
  prompt: '',
  canEdit,
  freshSession: false,
  onEnter: [],
  onLeave: [],
  ...stamped,
});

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
  questionIds: [],
  tagIds: [],
  approvedAt: null,
  branch: null,
  worktreePath: null,
  outcome: null,
  ...stamped,
  ...changes,
});

const session = (id: string, workItemId: string | null): SessionState => ({
  id,
  projectId: 'p1',
  workItemId,
  agent: 'fake',
  agentSessionId: null,
  status: 'idle',
  queued: [],
  ...stamped,
});

const event = (
  sessionId: string,
  seq: number,
  at: number,
  type: string,
  data: unknown,
): SessionEventRecord => ({
  id: `${sessionId}-${seq}`,
  sessionId,
  seq,
  createdAt: new Date(at),
  type,
  data,
});

/**
 * Mocks that answer the way the real ones do: TUK-12 has `items`, on a board
 * where In progress can change the code and Review can't, and its work items
 * have `sessions` with `events`.
 */
function setup({
  items = [
    item(1, {branch: 'tukod/TUK-12-W1', worktreePath: '/wt/TUK-12-W1'}),
    item(2),
  ],
  sessions = [],
  events = [],
  taskChanges = {},
}: {
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  taskChanges?: Partial<TaskState>;
} = {}) {
  let saved = [...items];
  const sent: Array<[string, string]> = [];
  const projectService = {
    getProject: vi
      .fn<ProjectService['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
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
        .mockResolvedValue([column('doing', true), column('review', false)]),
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
    boardService: {} as BoardService,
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
    sent,
    moveTo: (number: number, columnId: string) => {
      saved = saved.map(i => (i.number === number ? {...i, columnId} : i));
    },
  };
}

const record = (workItemId: string | null): SessionRecord => ({
  id: 's1',
  projectId: 'p1',
  workItemId,
  agent: 'fake',
  agentSessionId: null,
  ...stamped,
});

const edit = {toolCall: {kind: 'edit'} as ToolCall};
const read = {toolCall: {kind: 'read'} as ToolCall};

describe('sessionOptions', () => {
  it("starts in the work item's worktree, told who it is, the project, the task and the work item", async () => {
    const {service} = setup();

    const options = await service.sessionOptions(record('w1'));

    expect(options.cwd).toBe('/wt/TUK-12-W1');
    expect(options.additionalDirectories).toEqual(['/work/docs']);
    const text = options.systemPrompt?.text ?? '';
    expect(options.systemPrompt?.mode).toBe('append');
    expect(text).toMatch(
      /^You are an agent in tukod working on W1 of the task TUK-12, "Sessions", in the project "tukod"\.\nYou work in \/wt\/TUK-12-W1, on the branch tukod\/TUK-12-W1\./,
    );
    expect(text).toContain('\n\n# Project: tukod\n\n# Task TUK-12: Sessions\n');
    expect(text).toMatch(
      /\n\n# Your work item: W1 of TUK-12\nTitle: Item 1\nDescription: None\.\nColumn: In progress \(you can change the code\)\nOutcome so far: None yet\.\n\n## Test cases\n- T1: Saving a fact Expected: It is kept \[untested\]$/,
    );
    expect(options.tools?.map(t => t.name)).toEqual([
      'get_task',
      'get_work_item',
      'finish_work_item',
      'set_test_result',
      'ask_question',
      'read_work_item_events',
      'send_to_work_item',
    ]);
  });

  it("starts in the project's folder while the work item has no worktree, on the branch it has, if any", async () => {
    const {service} = setup({
      items: [item(1), item(2, {branch: 'feat/ivan-0012-schema'})],
    });

    const bare = await service.sessionOptions(record('w1'));
    const branched = await service.sessionOptions(record('w2'));

    expect(bare.cwd).toBe('/work/tukod');
    expect(bare.systemPrompt?.text).toContain('You work in /work/tukod.\n');
    expect(branched.cwd).toBe('/work/tukod');
    expect(branched.systemPrompt?.text).toContain(
      'You work in /work/tukod, on the branch feat/ivan-0012-schema.',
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

  it("refuses the project's own session", async () => {
    const {service} = setup();

    await expect(service.sessionOptions(record(null))).rejects.toStrictEqual(
      new NotAWorkItemSessionError('s1'),
    );
  });
});

describe('readWorkItemEvents', () => {
  const story = [
    event('s1', 1, 10, 'moved', {from: 'Todo', to: 'In progress'}),
    event('s1', 2, 20, 'prompt', {text: 'Build\n\nit.'}),
    event('s1', 3, 30, 'thought', {text: 'Hmm'}),
    event('s1', 4, 40, 'tool_call', {title: 'Write schema.ts'}),
    event('s1', 5, 50, 'message', {text: 'x'.repeat(600)}),
    event('s1', 6, 60, 'check_ran', {
      command: 'vp test',
      exitCode: 1,
      timedOut: false,
    }),
    event('s1', 7, 70, 'move_refused', {
      transition: 'Finish',
      message: 'It failed.',
    }),
    event('s2', 1, 65, 'failed', {message: 'The agent stopped.'}),
    event('s1', 8, 80, 'check_ran', {
      command: 'vp test',
      exitCode: 0,
      timedOut: false,
    }),
    event('s1', 9, 90, 'finished', {outcome: 'Done'}),
    event('s1', 10, 95, 'check_ran', {
      command: 'vp test',
      exitCode: null,
      timedOut: true,
    }),
    event('s1', 11, 99, 'action_failed', {
      action: 'merge',
      message: 'Conflict.',
    }),
    event('s1', 12, 100, 'stop', {stopReason: 'end_turn'}),
  ];

  it("tells another work item's story shortly, across its sessions, in order", async () => {
    const {service} = setup({
      sessions: [session('s1', 'w2'), session('s2', 'w2')],
      events: story,
    });

    expect(await service.readWorkItemEvents('t1', 2)).toBe(
      [
        'moved from "Todo" to "In progress"',
        'told: Build it.',
        'tool: Write schema.ts',
        `agent: ${'x'.repeat(500)}…`,
        'check `vp test`: failed with exit code 1',
        'turn failed: The agent stopped.',
        '"Finish" refused: It failed.',
        'check `vp test`: passed',
        'finished: Done',
        'check `vp test`: timed out',
        'merge failed: Conflict.',
      ].join('\n'),
    );
    expect(await service.readWorkItemEvents('t1', 2, 2)).toBe(
      ['check `vp test`: timed out', 'merge failed: Conflict.'].join('\n'),
    );
  });

  it('says when nothing has happened yet, and refuses a work item the task lacks', async () => {
    const {service} = setup();

    expect(await service.readWorkItemEvents('t1', 2)).toBe('Nothing yet.');
    await expect(service.readWorkItemEvents('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
  });
});

describe('sendToWorkItem', () => {
  it("sends it to the session the other work item's agent is in now, saying who it is from", async () => {
    const {service, sent} = setup({
      sessions: [session('s1', 'w2'), session('s2', 'w2')],
    });

    await service.sendToWorkItem('w1', 2, ' Renamed the table. ');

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
    expect(projectService.sessionOptions).toHaveBeenCalledWith('p1');
    expect((await scopes.sessionOptions(record('w1'))).cwd).toBe(
      '/wt/TUK-12-W1',
    );
    expect(services).toHaveBeenCalledTimes(2);
  });
});
