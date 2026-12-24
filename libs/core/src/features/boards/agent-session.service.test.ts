import type {
  ColumnCategory,
  ColumnRecord,
  NodeKind,
  NodePort,
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
  TestCaseRecord,
  WireRecord,
  WorkflowAgentRecord,
  WorkflowNodeRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {agentInstructions, type AgentScopeText} from '../prompts/built-in';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {CodingAgentService} from '../agents/coding-agent.service';
import type {TaskFilesService} from '../files/task-files.service';
import type {ProjectService} from '../projects/project.service';
import type {LabelService} from '../projects/label.service';
import type {SessionService, SessionState} from '../sessions/session.service';
import type {CodeCommentService} from '../tasks/code-comment.service';
import type {GoalService} from '../tasks/goal.service';
import type {MilestoneService} from '../tasks/milestone.service';
import type {QuestionService} from '../tasks/question.service';
import {NoWorktreeError, TaskNotFoundError} from '../tasks/task.errors';
import {describeTask, type TaskTextServices} from '../tasks/task.tools';
import type {TaskLinkService} from '../tasks/task-link.service';
import type {TaskService} from '../tasks/task.service';
import type {TaskState} from '../tasks/task-state';
import type {TestCaseService} from '../tasks/test-case.service';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkItemService} from '../tasks/work-item.service';
import {AgentNotFoundError} from '../workflows/workflow.errors';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import type {SentFileService} from '../files/sent-file.service';
import {AgentSessionService, sessionScopes} from './agent-session.service';
import {NotAnAgentSessionError} from './board.errors';
import type {BoardService} from './board.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const project: ProjectRecord = {
  id: 'p1',
  name: 'tukod',
  key: 'TUK',
  path: '/work/tukod',
  folders: ['/work/docs'],
  baseBranch: 'dev',
  workflowId: 'flow',
  ...stamped,
};

const task: TaskState = {
  id: 't1',
  projectId: 'p1',
  number: 12,
  title: 'Sessions',
  overview: '',
  scope: [],
  leftOut: '',
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  archivedAt: null,
  cleaning: null,
  fromBranch: 'dev',
  columnId: 'doing',
  lastAgentId: null,
  sendCounts: {},
  heldSends: [],
  envId: null,
  envBy: null,
  filePicks: [],
  key: 'TUK-12',
  status: 'in_progress',
  ...stamped,
};

const column = (
  id: string,
  name: string,
  category: ColumnCategory,
): ColumnRecord => ({
  id,
  workflowId: 'flow',
  name,
  position: 1,
  category,
  color: 'gray',
  ...stamped,
});

const columns = [
  column('todo', 'To do', 'unstarted'),
  column('doing', 'In progress', 'started'),
  column('review', 'Review', 'started'),
  column('done', 'Done', 'done'),
];

const agent = (
  id: string,
  name: string,
  changes: Partial<WorkflowAgentRecord> = {},
): WorkflowAgentRecord => ({
  id,
  workflowId: 'flow',
  name,
  position: 1,
  agent: 'claude-code',
  mode: null,
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  ...stamped,
  ...changes,
});

const build = agent('build', 'Build', {
  mode: 'auto',
  model: 'opus',
  effort: 'high',
  instructions:
    '{tukod}\n\n{project}\n\n{rules}\n\n{task}\n\nYou build {task.key}.',
});
/** One told nothing, on another coding agent. */
const reviewer = agent('reviewer', 'Reviewer', {agent: 'antigravity'});

const node = (
  id: string,
  kind: NodeKind,
  type: string,
  config: Record<string, unknown> = {},
): WorkflowNodeRecord => ({
  id,
  workflowId: 'flow',
  kind,
  type,
  config,
  x: 0,
  y: 0,
  ...stamped,
});

const wire = (
  fromNodeId: string,
  fromPort: NodePort,
  toNodeId: string,
): WireRecord => ({
  id: `${fromNodeId}-${fromPort}-${toNodeId}`,
  workflowId: 'flow',
  fromNodeId,
  fromPort,
  toNodeId,
  ...stamped,
});

/**
 * Build is told to do the work of a task that comes into In progress, and one
 * with work items left can't go to Review or Done.
 */
const board: Workflow = {
  workflow: {id: 'flow', name: 'Default', ...stamped},
  columns,
  agents: [build, reviewer],
  nodes: [
    node('moved', 'event', 'task_moved'),
    node('is-doing', 'condition', 'column_is', {
      which: 'to',
      columnIds: ['doing'],
    }),
    node('do-items', 'action', 'send', {
      agentId: 'build',
      text: 'Do the work items of {task.key}. {reply}',
    }),
    node('before', 'event', 'before_task_moved'),
    node('is-over', 'condition', 'column_is', {
      which: 'to',
      columnIds: ['review', 'done'],
    }),
    node('all-done', 'condition', 'work_items_done'),
    node('refuse', 'action', 'refuse', {reason: 'Not all done.'}),
  ],
  wires: [
    wire('moved', 'out', 'is-doing'),
    wire('is-doing', 'doing', 'do-items'),
    wire('before', 'out', 'is-over'),
    wire('is-over', 'review', 'all-done'),
    wire('is-over', 'done', 'all-done'),
    wire('all-done', 'no', 'refuse'),
  ],
};

const item = (
  number: number,
  changes: Partial<WorkItemRecord> = {},
): WorkItemRecord => ({
  id: `w${number}`,
  taskId: 't1',
  number,
  title: `Item ${number}`,
  description: '',
  status: 'todo',
  request: null,
  milestoneId: null,
  goalIds: [],
  labelIds: [],
  outcome: null,
  ...stamped,
  ...changes,
});

/** A session as it is saved: `agentId`'s for the task, or its story. */
const record = (
  id: string,
  agentId: string | null,
  changes: Partial<SessionRecord> = {},
): SessionRecord => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  story: agentId === null,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  told: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  ...stamped,
  ...changes,
});

const session = (
  id: string,
  agentId: string | null,
  changes: Partial<SessionRecord> = {},
): SessionState => ({
  ...record(id, agentId, changes),
  status: 'idle',
  queued: [],
});

/** One of the project's chats, as it is saved. */
const chat = (changes: Partial<SessionRecord> = {}) =>
  record('chat', null, {taskId: null, story: false, ...changes});

/** At `second` past 09:00 on 2 December 2026, UTC. */
const at = (second: number) => new Date(Date.UTC(2026, 11, 2, 9, 0, second));

const event = (
  sessionId: string,
  seq: number,
  second: number,
  type: string,
  data: unknown,
  workItemId = 'w2',
): SessionEventRecord => ({
  id: `${sessionId}-${seq}`,
  sessionId,
  seq,
  createdAt: at(second),
  type,
  data,
  workItemId,
});

/**
 * Mocks that answer the way the real ones do: TUK-12 has `items`, its
 * project's board is `board` with `rules`, and it has `sessions` with
 * `events`. Making a session saves it. Sending to a session starts its agent,
 * and a turn that never ends.
 */
function setup({
  items = [item(1), item(2), item(3)],
  sessions: initialSessions = [],
  events = [],
  testCases = [],
  taskChanges = {},
  rules = {'rule.xero': 'The rule Xero: never call it'},
  hasBoard = true,
}: {
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  testCases?: TestCaseRecord[];
  taskChanges?: Partial<TaskState>;
  rules?: Record<string, string>;
  hasBoard?: boolean;
} = {}) {
  let sessions = [...initialSessions];
  const projectService = {
    getProject: vi
      .fn<ProjectService['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
    describeProjectParts: vi
      .fn<ProjectService['describeProjectParts']>()
      .mockImplementation(id =>
        id === 'p1'
          ? Promise.resolve({
              project: '# Project: tukod',
              rules: '# Rules of tukod\n- Xero: never call it',
              eachRule: {...rules},
            })
          : Promise.reject(new ProjectNotFoundError(id)),
      ),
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
    getWorkItemByNumber: vi
      .fn<WorkItemRepository['getWorkItemByNumber']>()
      .mockImplementation((taskId, number) =>
        Promise.resolve(
          items.find(i => i.taskId === taskId && i.number === number) ?? null,
        ),
      ),
  };
  const sessionService = {
    findAgentSession: vi
      .fn<SessionService['findAgentSession']>()
      .mockImplementation((agentId, taskId) =>
        Promise.resolve(
          sessions.find(
            s =>
              s.agentId === agentId &&
              s.taskId === taskId &&
              s.clearedAt === null,
          ) ?? null,
        ),
      ),
    // Like the real one: no longer its agent's, its log kept.
    clearSession: vi
      .fn<SessionService['clearSession']>()
      .mockImplementation(id => {
        sessions = sessions.map(s =>
          s.id === id ? {...s, clearedAt: new Date()} : s,
        );
        return Promise.resolve();
      }),
    storyOf: vi
      .fn<SessionService['storyOf']>()
      .mockImplementation(of =>
        Promise.resolve(session(`story-${of.id}`, null, {taskId: of.id})),
      ),
    log: vi
      .fn<SessionService['log']>()
      .mockImplementation((sessionId, type, data, workItemId) =>
        Promise.resolve({
          id: 'e1',
          sessionId,
          seq: 1,
          type,
          data,
          workItemId: workItemId ?? null,
          createdAt: new Date(0),
        }),
      ),
    createTaskSession: vi
      .fn<SessionService['createTaskSession']>()
      .mockImplementation(made => {
        const created = session(`made-${sessions.length + 1}`, made.agentId, {
          projectId: made.projectId,
          taskId: made.taskId,
          agent: made.agent ?? 'claude-code',
        });
        sessions.push(created);
        return Promise.resolve(created);
      }),
    keepTold: vi
      .fn<SessionService['keepTold']>()
      .mockImplementation((id, told) => {
        sessions = sessions.map(s => (s.id === id ? {...s, told} : s));
        return Promise.resolve();
      }),
    // A turn that never ends: nothing may wait for it.
    send: vi.fn<SessionService['send']>().mockImplementation(id => {
      sessions = sessions.map(s =>
        s.id === id ? {...s, agentSessionId: `acp-${id}`} : s,
      );
      return new Promise(() => {});
    }),
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(taskId =>
        Promise.resolve(sessions.filter(s => s.taskId === taskId)),
      ),
    listWorkItemEvents: vi
      .fn<SessionService['listWorkItemEvents']>()
      .mockImplementation(id =>
        Promise.resolve(events.filter(e => e.workItemId === id)),
      ),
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
        .mockImplementation(taskId =>
          Promise.resolve(items.filter(i => i.taskId === taskId)),
        ),
    },
    workflowService: {
      boardOf: vi
        .fn<WorkflowService['boardOf']>()
        .mockImplementation(id =>
          Promise.resolve(id === 'p1' && hasBoard ? board : null),
        ),
      columnsOf: vi
        .fn<WorkflowService['columnsOf']>()
        .mockImplementation(id =>
          Promise.resolve(id === 'p1' && hasBoard ? columns : []),
        ),
    },
    testCaseService: {
      listTestCases: vi
        .fn<TestCaseService['listTestCases']>()
        .mockImplementation((_taskId, number) =>
          Promise.resolve(testCases.filter(t => t.workItemId === `w${number}`)),
        ),
    },
    taskLinkService: {
      linksOf: vi
        .fn<TaskLinkService['linksOf']>()
        .mockResolvedValue({needs: [], waitedBy: [], related: []}),
    },
    labelService: {
      listLabels: vi.fn<LabelService['listLabels']>().mockResolvedValue([]),
    },
  };
  /** The tasks whose scratch folder was made. */
  const scratchMade: string[] = [];
  // AgentSessionService only uses these methods, so only those are mocked.
  // The board service is only handed to its tools.
  const service = new AgentSessionService({
    projectService: projectService as unknown as ProjectService,
    taskService: taskService as unknown as TaskService,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    boardService: {} as BoardService,
    // Only its tools use it, and nothing here runs them.
    taskFilesService: {} as TaskFilesService,
    scratchService: {
      pathOf: key => `/scratch/${key}`,
      folderOf: key => {
        scratchMade.push(key);
        return Promise.resolve(`/scratch/${key}`);
      },
    },
    questionService: textServices.questionService as unknown as QuestionService,
    milestoneService:
      textServices.milestoneService as unknown as MilestoneService,
    goalService: textServices.goalService as unknown as GoalService,
    workItemService: textServices.workItemService as unknown as WorkItemService,
    workflowService: textServices.workflowService as unknown as WorkflowService,
    testCaseService: textServices.testCaseService as unknown as TestCaseService,
    labelService: textServices.labelService as unknown as LabelService,
    taskLinkService: textServices.taskLinkService,
    // Only its tools use it, and nothing here runs them.
    codeCommentService: {} as CodeCommentService,
  });
  return {
    service,
    scratchMade,
    projectService,
    sessionService,
    textServices: textServices as unknown as TaskTextServices,
  };
}

describe('sessionFor', () => {
  it("reuses the named agent's session for the task, or makes it on the agent's own coding agent", async () => {
    const own = session('s-build', 'build');
    const {service, sessionService} = setup({sessions: [own]});

    expect(await service.sessionFor(task, build)).toEqual(own);
    const made = await service.sessionFor(task, reviewer);

    expect(sessionService.findAgentSession.mock.calls).toEqual([
      ['build', 't1'],
      ['reviewer', 't1'],
    ]);
    expect(sessionService.createTaskSession.mock.calls).toEqual([
      [
        {
          projectId: 'p1',
          taskId: 't1',
          agentId: 'reviewer',
          agent: 'antigravity',
        },
      ],
    ]);
    expect(made).toMatchObject({agentId: 'reviewer', agent: 'antigravity'});
    // From then on it is the one it keeps.
    expect(await service.sessionFor(task, reviewer)).toEqual(made);
    expect(sessionService.createTaskSession).toHaveBeenCalledOnce();
  });

  it('keeps one for each task', async () => {
    const {service} = setup({sessions: [session('s-build', 'build')]});

    expect(
      await service.sessionFor({id: 't2', projectId: 'p1'}, build),
    ).toMatchObject({id: 'made-2', taskId: 't2', agentId: 'build'});
  });
});

describe('send', () => {
  it("sends to the named agent's session with the options given, without waiting for its turn", async () => {
    const own = session('s-build', 'build');
    const {service, sessionService} = setup({sessions: [own]});
    const options = {
      source: {from: 'Workflow', nodeId: 'do-items'},
      workItemId: 'w1',
      cause: {event: 'task_moved', byPerson: false},
      images: [{mimeType: 'image/png', data: 'iVBORw0KGgo='}],
    };

    const sent = await service.send(task, build, 'Do it.', options);

    expect(sent.session).toEqual(own);
    expect(sessionService.send.mock.calls).toEqual([
      ['s-build', 'Do it.', options],
    ]);
  });

  it('keeps what its instructions tell it now of the rules and the task, line by line', async () => {
    const {service, sessionService} = setup({
      sessions: [session('s-build', 'build')],
      items: [item(1)],
    });

    await service.send(task, build, 'Do it.', {});

    expect(sessionService.keepTold.mock.calls).toEqual([
      [
        's-build',
        {
          column: 'The task is in "In progress" now.',
          'rule.xero': 'The rule Xero: never call it',
          'task.title': 'Title: Sessions',
          'task.overview': 'Overview: Not set.',
          W1: 'W1: Item 1',
        },
      ],
    ]);
  });

  it('notes with a later message what changed since the last one, and nothing when nothing did', async () => {
    const taskChanges: Partial<TaskState> = {};
    const rules: Record<string, string> = {
      'rule.xero': 'The rule Xero: never call it',
    };
    const {service, sessionService} = setup({taskChanges, rules});

    // It starts with it all as it is now.
    await service.send(task, build, 'First.', {});
    await service.send(task, build, 'Second.', {});
    taskChanges.columnId = 'review';
    taskChanges.overview = 'Keep them';
    rules['rule.tests'] = 'The rule Tests: run them';
    delete rules['rule.xero'];
    const options = {source: {from: 'Workflow'}};
    await service.send(task, build, 'Third.', options);
    await service.send(task, build, 'Fourth.', options);

    const note = [
      'Changed since last time:',
      '- The task is in "Review" now.',
      '- The rule Tests: run them',
      '- Overview: Keep them',
      '- No longer so: The rule Xero: never call it',
    ].join('\n');
    expect(sessionService.send.mock.calls).toEqual([
      ['made-1', 'First.', {}],
      ['made-1', 'Second.', {}],
      ['made-1', 'Third.', {...options, note}],
      ['made-1', 'Fourth.', options],
    ]);
  });

  it('puts a note given with the message before what changed', async () => {
    const taskChanges: Partial<TaskState> = {};
    const {service, sessionService} = setup({taskChanges});
    const noteOf = async (note?: string) => {
      await service.send(task, build, 'Hm', note === undefined ? {} : {note});
      return sessionService.send.mock.lastCall?.[2]?.note;
    };

    expect(await noteOf('(Answer it.)')).toBe('(Answer it.)');
    taskChanges.columnId = 'review';
    expect(await noteOf('(Answer it.)')).toBe(
      '(Answer it.)\n\nChanged since last time:\n- The task is in "Review" now.',
    );
    expect(await noteOf()).toBeUndefined();
  });

  it('notes only what changed in the blocks its instructions have', async () => {
    const saidWith = async (instructions: string) => {
      const taskChanges: Partial<TaskState> = {};
      const rules: Record<string, string> = {};
      const {service, sessionService} = setup({taskChanges, rules});
      const one = agent('build', 'Build', {instructions});
      await service.send(task, one, 'First.', {});
      taskChanges.columnId = 'review';
      taskChanges.overview = 'Keep them';
      rules['rule.tests'] = 'The rule Tests: run them';
      await service.send(task, one, 'Second.', {});
      return sessionService.send.mock.lastCall?.[2];
    };
    const noted = (...lines: string[]) => ({
      note: ['Changed since last time:', ...lines].join('\n'),
    });

    expect(await saidWith('{tukod}')).toEqual(
      noted('- The task is in "Review" now.'),
    );
    expect(await saidWith('{task}')).toEqual(
      noted('- The task is in "Review" now.', '- Overview: Keep them'),
    );
    expect(await saidWith('{rules}')).toEqual(
      noted('- The rule Tests: run them'),
    );
    expect(await saidWith('{project} You build {task.key}.')).toEqual({});
    expect(await saidWith('')).toEqual({});
  });

  it("notes nothing to one that hasn't started yet, or when what it was told isn't known", async () => {
    const notStarted = setup({
      sessions: [
        session('s-build', 'build', {
          told: {'task.overview': 'Overview: Older'},
        }),
      ],
    });
    const notKnown = setup({
      sessions: [session('s-build', 'build', {agentSessionId: 'acp-1'})],
    });

    for (const {service, sessionService} of [notStarted, notKnown]) {
      await service.send(task, build, 'Do it.', {});

      expect(sessionService.send.mock.calls).toEqual([
        ['s-build', 'Do it.', {}],
      ]);
      // The next message can say what changed since this one.
      expect(sessionService.keepTold.mock.calls[0]?.[1]).toMatchObject({
        'task.overview': 'Overview: Not set.',
      });
    }
  });

  it('says nothing of the column of a task that is in none', async () => {
    const {service, sessionService} = setup({taskChanges: {columnId: null}});
    const one = agent('build', 'Build', {instructions: '{tukod}'});

    await service.send(task, one, 'Do it.', {});

    expect(sessionService.keepTold.mock.calls).toEqual([['made-1', {}]]);
  });

  it('refuses a task that is gone', async () => {
    const {service, sessionService} = setup();

    await expect(
      service.send({id: 't9', projectId: 'p1'}, build, 'Do it.', {}),
    ).rejects.toStrictEqual(new TaskNotFoundError('t9'));
    expect(sessionService.send).not.toHaveBeenCalled();
  });

  it('makes the session first when the agent has none yet', async () => {
    const {service, sessionService} = setup();

    const {session: made} = await service.send(task, build, 'Do it.', {});

    expect(made).toMatchObject({id: 'made-1', agentId: 'build'});
    expect(sessionService.send).toHaveBeenCalledWith('made-1', 'Do it.', {});
  });

  it('says how the turn ends once it does', async () => {
    const {service, sessionService} = setup();
    sessionService.send.mockResolvedValueOnce('cancelled');

    const {turn} = await service.send(task, build, 'Do it.', {});

    expect(await turn).toBe('cancelled');
  });

  it("doesn't leave a turn that fails unhandled when nobody waits for it", async () => {
    const {service, sessionService} = setup();
    // A plain function: a mock would handle the failure itself.
    Object.assign(sessionService, {
      send: () => Promise.reject(new Error('No agent.')),
    });
    const unhandled = vi.fn<(reason: unknown) => void>();
    process.on('unhandledRejection', unhandled);

    const {turn} = await service.send(task, build, 'Do it.', {});
    await new Promise(resolve => setTimeout(resolve, 10));
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    await expect(turn).rejects.toStrictEqual(new Error('No agent.'));
  });
});

describe('clearSession', () => {
  it("clears the named agent's session for the task, and says so in the task's story", async () => {
    const {service, sessionService} = setup({
      sessions: [
        session('s-build', 'build'),
        session('s-review', 'reviewer'),
        session('s-other', 'build', {taskId: 't2'}),
      ],
    });

    await service.clearSession(task, build);

    expect(sessionService.clearSession.mock.calls).toEqual([['s-build']]);
    expect(sessionService.log.mock.calls).toEqual([
      ['story-t1', 'session_cleared', {agent: 'Build'}],
    ]);
    // The next message to it starts a new one.
    expect(await service.sessionFor(task, build)).toMatchObject({
      id: 'made-4',
      agentId: 'build',
    });
  });

  it('does nothing for an agent with no session yet', async () => {
    const {service, sessionService} = setup({
      sessions: [session('s-review', 'reviewer')],
    });

    await service.clearSession(task, build);

    expect(sessionService.clearSession).not.toHaveBeenCalled();
    expect(sessionService.log).not.toHaveBeenCalled();
  });
});

describe('scope', () => {
  it("is the session's task and its named agent, as they are now", async () => {
    const {service} = setup({taskChanges: {title: 'Renamed'}});

    expect(await service.scope(record('s1', 'reviewer'))).toEqual({
      task: {...task, title: 'Renamed'},
      agent: reviewer,
    });
  });

  it("refuses a project's chat, a task's story, a task that is gone, and an agent the board doesn't have", async () => {
    const {service} = setup();
    const noBoard = setup({hasBoard: false});

    await expect(service.scope(chat())).rejects.toStrictEqual(
      new NotAnAgentSessionError('chat'),
    );
    await expect(service.scope(record('story', null))).rejects.toStrictEqual(
      new NotAnAgentSessionError('story'),
    );
    await expect(
      service.scope(record('s1', 'build', {taskId: 't9'})),
    ).rejects.toStrictEqual(new TaskNotFoundError('t9'));
    await expect(service.scope(record('s1', 'ghost'))).rejects.toStrictEqual(
      new AgentNotFoundError('ghost'),
    );
    await expect(
      noBoard.service.scope(record('s1', 'build')),
    ).rejects.toStrictEqual(new AgentNotFoundError('build'));
  });
});

/** What the `{tukod}` block says to Build, about TUK-12 in progress. */
const tukodBlock = (changes: Partial<AgentScopeText> = {}) =>
  agentInstructions({
    agentName: 'Build',
    project,
    task: {
      key: 'TUK-12',
      title: 'Sessions',
      folder: '/wt/TUK-12',
      scratch: '/scratch/TUK-12',
    },
    columns: [
      {name: 'To do', category: 'unstarted', sends: [], needsAllDone: false},
      {
        name: 'In progress',
        category: 'started',
        // What only the event says stays a blank.
        sends: [{agent: 'Build', text: 'Do the work items of TUK-12. {reply}'}],
        needsAllDone: false,
      },
      {name: 'Review', category: 'started', sends: [], needsAllDone: true},
      {name: 'Done', category: 'done', sends: [], needsAllDone: true},
    ],
    column: 'In progress',
    ...changes,
  });

describe('instructionsFor', () => {
  const told = (instructions: string) =>
    agent('build', 'Build', {instructions});

  it('fills in each block as it is now, and the blanks', async () => {
    const {service, textServices} = setup();

    expect(await service.instructionsFor(build, task)).toBe(
      [
        tukodBlock(),
        '# Project: tukod',
        '# Rules of tukod\n- Xero: never call it',
        await describeTask(textServices, task),
        'You build TUK-12.',
      ].join('\n\n'),
    );
  });

  it('is only what is written: a block left out is not added, and a blank with no value stays', async () => {
    const {service} = setup();

    expect(
      await service.instructionsFor(
        told('  Review {task.key}, "{task.title}", for {project.name}. {by}\n'),
        task,
      ),
    ).toBe('Review TUK-12, "Sessions", for tukod. {by}');
    expect(await service.instructionsFor(told('{rules}'), task)).toBe(
      '# Rules of tukod\n- Xero: never call it',
    );
    expect(await service.instructionsFor(told('{project}'), task)).toBe(
      '# Project: tukod',
    );
    expect(await service.instructionsFor(told(' \n'), task)).toBe('');
  });

  it('works for a task with no folder or column, and a project with no board', async () => {
    const {service} = setup();
    const noBoard = setup({hasBoard: false});

    expect(
      await service.instructionsFor(told('{tukod}'), {
        ...task,
        worktreePath: null,
        columnId: null,
      }),
    ).toBe(
      tukodBlock({
        task: {
          key: 'TUK-12',
          title: 'Sessions',
          folder: '',
          scratch: '/scratch/TUK-12',
        },
        column: null,
      }),
    );
    expect(await noBoard.service.instructionsFor(told('{tukod}'), task)).toBe(
      tukodBlock({columns: [], column: null}),
    );
  });

  it('refuses a task whose project is gone', async () => {
    const {service} = setup();

    await expect(
      service.instructionsFor(build, {...task, projectId: 'p9'}),
    ).rejects.toStrictEqual(new ProjectNotFoundError('p9'));
  });
});

describe('sessionOptions', () => {
  it("starts in the task's folder, reaching the project's and its scratch folder, told its instructions and nothing else", async () => {
    const {service, scratchMade} = setup();

    const options = await service.sessionOptions(record('s1', 'build'));

    expect(options.cwd).toBe('/wt/TUK-12');
    expect(options.additionalDirectories).toEqual([
      '/work/tukod',
      '/work/docs',
      '/scratch/TUK-12',
    ]);
    expect(scratchMade).toEqual(['TUK-12']);
    // Its mode, model and effort are the session scope's to set, and what it
    // asks is the person's to answer.
    expect('mode' in options).toBe(false);
    expect(options.canUseTool).toBeUndefined();
    expect(options.systemPrompt).toEqual({
      mode: 'append',
      text: await service.instructionsFor(build, task),
    });
  });

  it('is told nothing at all when its instructions are blank', async () => {
    const {service} = setup();

    const options = await service.sessionOptions(record('s1', 'reviewer'));

    expect(options.cwd).toBe('/wt/TUK-12');
    expect('systemPrompt' in options).toBe(false);
  });

  it('gives it the tools to work on its task', async () => {
    const {service} = setup();

    const {tools} = await service.sessionOptions(record('s1', 'build'));

    expect(tools?.map(t => t.name)).toEqual([
      'get_task',
      'update_task',
      'list_envs',
      'use_env',
      'get_work_item',
      'add_work_item',
      'start_work_item',
      'finish_work_item',
      'add_test_case',
      'set_test_result',
      'list_comments',
      'finish_comment',
      'ask_question',
      'answer_question',
      'change_question',
      'remove_question',
      'pause',
      'resume',
      'request_changes',
      'move_task',
      'get_work_item_events',
    ]);
  });

  it("refuses once the task's folder is gone, and a session that is no named agent's", async () => {
    const {service} = setup({taskChanges: {worktreePath: null}});

    await expect(
      service.sessionOptions(record('s1', 'build')),
    ).rejects.toStrictEqual(new NoWorktreeError('TUK-12'));
    await expect(service.sessionOptions(chat())).rejects.toStrictEqual(
      new NotAnAgentSessionError('chat'),
    );
  });
});

describe('describeWorkItem', () => {
  it('says how far it is, what was asked to change, its outcome and its test cases', async () => {
    const {service} = setup({
      items: [
        item(2, {
          title: 'Table',
          description: 'One row per session.',
          status: 'active',
          request: 'Name it sessions',
          outcome: 'Made the table.',
        }),
      ],
      testCases: [
        {
          id: 'w2-t1',
          workItemId: 'w2',
          number: 1,
          text: 'Saves a session',
          expected: 'It is read back',
          status: 'failed',
          note: 'No id',
          ...stamped,
        },
      ],
    });

    expect(await service.describeWorkItem('t1', 2)).toBe(
      [
        '# W2 of TUK-12',
        'Title: Table',
        'Description: One row per session.',
        'Status: being done now',
        'The person asked to change: Name it sessions',
        'Outcome so far: Made the table.',
        '',
        '## Test cases',
        '- T1: Saves a session Expected: It is read back [failed: No id]',
      ].join('\n'),
    );
  });

  it('says what it has none of, and nothing of changes when none were asked for', async () => {
    const {service} = setup();

    expect(await service.describeWorkItem('t1', 1)).toBe(
      [
        '# W1 of TUK-12',
        'Title: Item 1',
        'Description: None.',
        'Status: to do',
        'Outcome so far: None yet.',
        '',
        '## Test cases',
        'None yet.',
      ].join('\n'),
    );
  });

  it('refuses a work item the task lacks, and a task that is gone', async () => {
    const {service} = setup();

    await expect(service.describeWorkItem('t1', 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    await expect(service.describeWorkItem('t9', 1)).rejects.toStrictEqual(
      new TaskNotFoundError('t9'),
    );
  });
});

describe('getWorkItemEvents', () => {
  it("tells a work item's story in order across its sessions, naming each by its named agent, and anything else as tukod", async () => {
    const {service} = setup({
      sessions: [
        session('story', null),
        session('s-build', 'build'),
        session('s-review', 'reviewer'),
        // Its agent is no longer in the workflow.
        session('s-old', 'ghost'),
      ],
      events: [
        event('story', 1, 1, 'item_started', {number: 2, agent: 'Build'}),
        event('s-build', 1, 2, 'prompt', {text: 'Do W2.'}),
        event('s-build', 2, 3, 'usage', {used: 10}),
        event('s-build', 3, 4, 'message', {text: 'Done.'}),
        event('s-build', 4, 5, 'message', {text: 'Of W1.'}, 'w1'),
        event('story', 2, 6, 'item_finished', {number: 2, title: 'Item 2'}),
        event('story', 3, 7, 'item_finished', {outcome: 'Saved it.'}),
        event('s-review', 1, 8, 'message', {text: 'Seen.'}),
        event('s-old', 1, 9, 'message', {text: 'From long ago.'}),
        event('s-gone', 1, 10, 'message', {text: 'From nowhere.'}),
      ],
    });

    expect(await service.getWorkItemEvents('t1', 2)).toBe(
      [
        'Events 1–8 of 8 of W2:',
        '1. 2026-12-02 09:00:01Z [tukod] Build started on it',
        '2. 2026-12-02 09:00:02Z [Build] told: Do W2.',
        '3. 2026-12-02 09:00:04Z [Build] said: Done.',
        '4. 2026-12-02 09:00:06Z [tukod] done',
        '5. 2026-12-02 09:00:07Z [tukod] done: Saved it.',
        '6. 2026-12-02 09:00:08Z [Reviewer] said: Seen.',
        '7. 2026-12-02 09:00:09Z [tukod] said: From long ago.',
        '8. 2026-12-02 09:00:10Z [tukod] said: From nowhere.',
      ].join('\n'),
    );
  });

  it('says each kind of event in words, naming tools by their titles, and leaves out what tells nothing', async () => {
    const said: Array<[type: string, data: unknown]> = [
      ['thought', {text: 'Hm.'}],
      ['tool_call', {toolCallId: 'c1', title: 'Read a.ts'}],
      ['tool_update', {toolCallId: 'c1', status: 'in_progress'}],
      ['tool_update', {toolCallId: 'c1', status: 'completed'}],
      ['tool_call', {toolCallId: 'c2'}],
      ['tool_update', {toolCallId: 'c2', title: 'Edit b.ts', status: 'failed'}],
      ['permission_asked', {toolCallId: 'c3', toolCall: {title: 'Run it'}}],
      ['permission', {toolCallId: 'c3', decision: 'allow'}],
      [
        'plan',
        {
          entries: [
            {status: 'completed', content: 'Read'},
            {status: 'pending', content: 'Write'},
          ],
        },
      ],
      ['question_asked', {number: 1, text: 'Which name?'}],
      ['question_answered', {number: 1, answer: 'users'}],
      ['test_marked', {number: 1, status: 'passed', note: null}],
      ['test_marked', {number: 2, status: 'failed', note: 'No id'}],
      ['stop', {stopReason: 'end_turn'}],
      ['cancel', {}],
      ['failed', {reason: 'error', message: 'It crashed.'}],
      ['resume_failed', {message: 'No conversation found.'}],
      ['usage', {used: 10}],
      ['settings', {}],
      ['mode', {}],
      ['setting', {}],
      ['other', {}],
      ['workflow_ran', {nodes: []}],
      ['something_new', {a: 1}],
    ];
    const {service} = setup({
      sessions: [session('s-build', 'build')],
      events: said.map(([type, data], n) =>
        event('s-build', n + 1, 0, type, data),
      ),
    });

    const [, ...lines] = (await service.getWorkItemEvents('t1', 2)).split('\n');

    expect(lines.map(line => line.split('[Build] ')[1])).toEqual([
      'thought: Hm.',
      'tool: Read a.ts',
      'tool completed: Read a.ts',
      'tool: c2',
      'tool failed: Edit b.ts',
      'asked the person to allow: Run it',
      'permission allow: Run it',
      'plan: [completed] Read; [pending] Write',
      'asked Q1: Which name?',
      'Q1 answered: users',
      'T1 marked passed',
      'T2 marked failed: No id',
      'turn ended: end_turn',
      'turn stopped',
      'turn failed: It crashed.',
      "its earlier conversation couldn't be resumed: No conversation found.",
      'something_new: {"a":1}',
    ]);
  });

  it('gives the last 50 with no range, 50 from where it starts, up to where it ends, or the range asked for, both ends included', async () => {
    const many = Array.from({length: 60}, (_, n) =>
      event('s-build', n + 1, n, 'prompt', {text: `p${n + 1}`}),
    );
    const {service} = setup({
      sessions: [session('s-build', 'build')],
      events: many,
    });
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
    expect(await numbers({from: 5})).toEqual({
      header: 'Events 5–54 of 60 of W2:',
      first: '5',
      last: '54',
      count: 50,
    });
    expect(await numbers({to: 20})).toEqual({
      header: 'Events 1–20 of 60 of W2:',
      first: '1',
      last: '20',
      count: 20,
    });
    expect(await numbers({to: 58})).toEqual({
      header: 'Events 9–58 of 60 of W2:',
      first: '9',
      last: '58',
      count: 50,
    });
    expect(await numbers({from: 3, to: 4})).toEqual({
      header: 'Events 3–4 of 60 of W2:',
      first: '3',
      last: '4',
      count: 2,
    });
    expect(await numbers({from: 55, to: 99})).toEqual({
      header: 'Events 55–60 of 60 of W2:',
      first: '55',
      last: '60',
      count: 6,
    });
    expect(await service.getWorkItemEvents('t1', 2, {from: 3, to: 4})).toBe(
      [
        'Events 3–4 of 60 of W2:',
        '3. 2026-12-02 09:00:02Z [Build] told: p3',
        '4. 2026-12-02 09:00:03Z [Build] told: p4',
      ].join('\n'),
    );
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

describe('sessionScopes', () => {
  /** Like the real one with no defaults set: only what the session sets. */
  const codingAgents = () => ({
    settingsFor: vi
      .fn<CodingAgentService['settingsFor']>()
      .mockImplementation((_agent, own) =>
        Promise.resolve(
          Object.fromEntries(
            Object.entries(own).filter(([, value]) => value !== null),
          ),
        ),
      ),
  });

  it("gives a task's session its named agent's options and settings, and a chat its project's and its own, asking for the services each time", async () => {
    const {service, projectService} = setup();
    const codingAgentService = codingAgents();
    const services = vi.fn<Parameters<typeof sessionScopes>[0]>(() => ({
      projectService: projectService as unknown as ProjectService,
      agentSessionService: service,
      codingAgentService: codingAgentService as unknown as CodingAgentService,
      sentFileService: {
        folderOf: (id: string) => Promise.resolve(`/sent/${id}`),
      } as unknown as SentFileService,
    }));
    const scopes = sessionScopes(services);
    expect(services).not.toHaveBeenCalled();

    expect(
      await scopes.sessionOptions(chat({mode: 'plan', agent: 'antigravity'})),
    ).toEqual({
      cwd: '/work/tukod',
      mode: 'plan',
      // What the person sent in it.
      additionalDirectories: ['/sent/chat'],
    });
    expect(projectService.sessionOptions).toHaveBeenCalledWith('p1', 'chat');
    expect(await scopes.sessionOptions(record('s1', 'build'))).toMatchObject({
      cwd: '/wt/TUK-12',
      additionalDirectories: [
        '/work/tukod',
        '/work/docs',
        '/scratch/TUK-12',
        '/sent/t1',
      ],
      mode: 'auto',
      model: 'opus',
      effort: 'high',
    });
    expect(codingAgentService.settingsFor.mock.calls).toEqual([
      [
        'antigravity',
        {mode: 'plan', model: null, effort: null, autoCompact: null},
      ],
      [
        'claude-code',
        {mode: 'auto', model: 'opus', effort: 'high', autoCompact: null},
      ],
    ]);
    expect(services).toHaveBeenCalledTimes(2);
  });
});
