import type {
  ColumnCategory,
  ColumnColor,
  ColumnRecord,
  ProjectRecord,
  SessionEventRecord,
  SessionRecord,
  WorkflowAgentRecord,
  WorkflowNodeRecord,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {agentInstructions} from '../prompts/built-in';
import {ProjectNotFoundError} from '../projects/project.errors';
import type {CodingAgentService} from '../agents/coding-agent.service';
import type {ProjectService} from '../projects/project.service';
import type {TagService} from '../projects/tag.service';
import type {SessionService, SessionState} from '../sessions/session.service';
import type {GoalService} from '../tasks/goal.service';
import type {MilestoneService} from '../tasks/milestone.service';
import type {QuestionService} from '../tasks/question.service';
import {NoWorktreeError} from '../tasks/task.errors';
import type {TaskService, TaskState} from '../tasks/task.service';
import type {TestCaseService} from '../tasks/test-case.service';
import {WorkItemNotFoundError} from '../tasks/work-item.errors';
import type {WorkItemService} from '../tasks/work-item.service';
import type {WorktreeService} from '../tasks/worktree.service';
import {
  AgentNotFoundError,
  NodeNotFoundError,
  WorkflowNotFoundError,
} from '../workflows/workflow.errors';
import type {Workflow, WorkflowService} from '../workflows/workflow.service';
import {AgentSessionService, sessionScopes} from './agent-session.service';
import {
  NotAnAgentSessionError,
  NoWorkItemSessionError,
  OwnWorkItemError,
  UnknownColumnError,
  WaitLoopError,
} from './board.errors';
import type {BoardService, BoardWorkItem} from './board.service';
import type {GraphRunner} from './graph-runner';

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
  type: 'feat',
  cancelledAt: null,
  worktreePath: '/wt/TUK-12',
  approvedAt: null,
  fromBranch: 'dev',
  key: 'TUK-12',
  status: 'in_progress',
  ...stamped,
};

const column = (
  id: string,
  name: string,
  category: ColumnCategory,
  color: ColumnColor,
): ColumnRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  category,
  color,
  ...stamped,
});

const columns = [
  column('todo', 'To do', 'unstarted', 'gray'),
  column('doing', 'In progress', 'started', 'amber'),
  column('review', 'Review', 'started', 'purple'),
  column('done', 'Done', 'done', 'green'),
];

const agent = (
  id: string,
  name: string,
  changes: Partial<WorkflowAgentRecord> = {},
): WorkflowAgentRecord => ({
  id,
  workflowId: 'board',
  name,
  position: 1,
  agent: 'claude-code',
  mode: null,
  model: null,
  effort: null,
  scope: 'item',
  instructions: '',
  autoCompact: null,
  ...stamped,
  ...changes,
});

/** Build keeps a session per work item; Reviewer one for the whole task. */
const build = agent('build', 'Build', {
  mode: 'auto',
  model: 'opus',
  effort: 'high',
  instructions: 'You build work items.',
});
const reviewer = agent('reviewer', 'Reviewer', {scope: 'task'});
const fixer = agent('fixer', 'Fixer');

const sendNode = (
  id: string,
  config: Record<string, unknown>,
): WorkflowNodeRecord => ({
  id,
  workflowId: 'board',
  kind: 'action',
  type: 'send',
  config,
  x: 0,
  y: 0,
  ...stamped,
});

const board: Workflow = {
  workflow: {
    id: 'board',
    name: 'Board',
    taskId: 't1',
    copiedFromId: 'saved',
    ...stamped,
  },
  columns,
  agents: [build, reviewer, fixer],
  nodes: [
    sendNode('do-it', {
      agentId: 'build',
      text: 'Do W{item.number}, "{item.title}", for {task.key}. {comment}',
    }),
    sendNode('review-it', {agentId: 'reviewer', text: 'Review it.'}),
    sendNode('with-context', {
      agentId: 'build',
      text: '{project}\n\n{rules}\n\n{task}\n\n{item}\n\nDo W{item.number}.',
    }),
    {...sendNode('end', {}), kind: 'event', type: 'end'},
  ],
  wires: [],
};

/** The saved workflow the board was copied from: the same, on no task. */
const savedFlow: Workflow = {
  ...board,
  workflow: {...board.workflow, id: 'saved', taskId: null, copiedFromId: null},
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
  columnId: 'doing',
  milestoneId: null,
  goalIds: [],
  tagIds: [],
  outcome: null,
  worktreePath: `/wt/TUK-12/W${number}`,
  sendCounts: {},
  heldSend: null,
  ...stamped,
  ...changes,
});

const session = (
  id: string,
  agentId: string | null,
  workItemId: string | null,
  changes: Partial<SessionState> = {},
): SessionState => ({
  id,
  projectId: 'p1',
  taskId: 't1',
  workItemId,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  status: 'idle',
  queued: [],
  ...stamped,
  ...changes,
});

/** A session as it is saved. */
const record = (
  agentId: string | null,
  workItemId: string | null,
  taskId: string | null = 't1',
): SessionRecord => ({
  id: 's1',
  projectId: 'p1',
  taskId,
  workItemId,
  agentId,
  agent: 'claude-code',
  agentSessionId: null,
  clearedAt: null,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  ...stamped,
});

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
 * Mocks that answer the way the real ones do: TUK-12 has `items` on
 * `board`, and `sessions` with `events`. Making a session saves it. Sending
 * to a session starts a turn that never ends. The board tells its watcher
 * the work items as they are, at once and whenever the test says they
 * changed.
 */
function setup({
  items = [item(1), item(2), item(3)],
  sessions: initialSessions = [],
  events = [],
  taskChanges = {},
}: {
  items?: WorkItemRecord[];
  sessions?: SessionState[];
  events?: SessionEventRecord[];
  taskChanges?: Partial<TaskState>;
} = {}) {
  let saved = [...items];
  let sessions = [...initialSessions];
  const projectService = {
    getProject: vi
      .fn<ProjectService['getProject']>()
      .mockImplementation(id => Promise.resolve(id === 'p1' ? project : null)),
    describeProject: vi
      .fn<ProjectService['describeProject']>()
      .mockResolvedValue('# Project: tukod'),
    describeProjectParts: vi
      .fn<ProjectService['describeProjectParts']>()
      .mockImplementation(id =>
        id === 'p1'
          ? Promise.resolve({
              project: '# Project: tukod',
              rules: '# Rules of tukod\n- Never call Xero',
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
    findAgentSession: vi
      .fn<SessionService['findAgentSession']>()
      .mockImplementation((agentId, workItemId) =>
        Promise.resolve(
          sessions.find(
            s =>
              s.agentId === agentId &&
              s.workItemId === workItemId &&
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
    log: vi.fn<SessionService['log']>().mockResolvedValue({
      id: 'e1',
      sessionId: 's1',
      seq: 1,
      type: 'session_cleared',
      data: null,
      workItemId: null,
      createdAt: new Date(),
    }),
    createTaskSession: vi
      .fn<SessionService['createTaskSession']>()
      .mockImplementation(made => {
        const created = session(
          `made-${sessions.length + 1}`,
          made.agentId,
          made.workItemId,
          {projectId: made.projectId, taskId: made.taskId},
        );
        sessions.push(created);
        return Promise.resolve(created);
      }),
    // A turn that never ends: nothing may wait for it.
    send: vi
      .fn<SessionService['send']>()
      .mockImplementation(() => new Promise(() => {})),
    listWorkItemSessions: vi
      .fn<SessionService['listWorkItemSessions']>()
      .mockImplementation(id =>
        Promise.resolve(sessions.filter(s => s.workItemId === id)),
      ),
    listTaskSessions: vi
      .fn<SessionService['listTaskSessions']>()
      .mockImplementation(taskId =>
        Promise.resolve(sessions.filter(s => s.taskId === taskId)),
      ),
    // The session's whole log, in order.
    listEvents: vi
      .fn<SessionService['listEvents']>()
      .mockImplementation(id =>
        Promise.resolve(
          events.filter(e => e.sessionId === id).sort((a, b) => a.seq - b.seq),
        ),
      ),
    listWorkItemEvents: vi
      .fn<SessionService['listWorkItemEvents']>()
      .mockImplementation(id =>
        Promise.resolve(events.filter(e => e.workItemId === id)),
      ),
  };
  const watchers = new Set<(items: BoardWorkItem[]) => void>();
  const boardItems = (): BoardWorkItem[] =>
    saved.map(i => ({
      ...i,
      sessions: sessions.filter(s => s.workItemId === i.id && s.agentId),
      failure: null,
      tests: {passed: 0, total: 0},
      held: i.heldSend,
    }));
  const boardService = {
    watchBoard: vi
      .fn<BoardService['watchBoard']>()
      .mockImplementation((_, watcher) => {
        watchers.add(watcher);
        queueMicrotask(() => {
          if (watchers.has(watcher)) watcher(boardItems());
        });
        return () => {
          watchers.delete(watcher);
        };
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
      getWorkflow: vi
        .fn<WorkflowService['getWorkflow']>()
        .mockImplementation(id =>
          id === 'board'
            ? Promise.resolve(board)
            : id === 'saved'
              ? Promise.resolve(savedFlow)
              : Promise.reject(new WorkflowNotFoundError(id)),
        ),
      getBoard: vi
        .fn<WorkflowService['getBoard']>()
        .mockImplementation(taskId =>
          Promise.resolve(taskId === 't1' ? board : null),
        ),
      listBoardColumns: vi
        .fn<WorkflowService['listBoardColumns']>()
        .mockImplementation(taskId =>
          Promise.resolve(taskId === 't1' ? columns : []),
        ),
    },
    testCaseService: {
      listTestCases: vi
        .fn<TestCaseService['listTestCases']>()
        .mockResolvedValue([]),
    },
    tagService: {
      listTags: vi.fn<TagService['listTags']>().mockResolvedValue([]),
    },
  };
  // AgentSessionService only uses these methods, so only those are mocked.
  // The worktree service and the graph runner are only handed to its tools.
  const service = new AgentSessionService({
    projectService: projectService as unknown as ProjectService,
    taskService: taskService as unknown as TaskService,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
    sessionService: sessionService as unknown as SessionService,
    worktreeService: {} as WorktreeService,
    boardService: boardService as unknown as BoardService,
    graphRunner: {} as GraphRunner,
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
    sessionService,
    watchers,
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

afterEach(() => {
  vi.useRealTimers();
});

describe('sessionFor', () => {
  it("reuses the named agent's session for the work item, or makes it", async () => {
    const own = session('s-build', 'build', 'w1');
    const {service, sessionService} = setup({sessions: [own]});

    expect(await service.sessionFor(task, build, item(1))).toEqual(own);
    const made = await service.sessionFor(task, build, item(2));

    expect(sessionService.findAgentSession.mock.calls).toEqual([
      ['build', 'w1'],
      ['build', 'w2'],
    ]);
    expect(sessionService.createTaskSession.mock.calls).toEqual([
      [
        {
          projectId: 'p1',
          taskId: 't1',
          agentId: 'build',
          workItemId: 'w2',
          agent: 'claude-code',
        },
      ],
    ]);
    expect(made).toMatchObject({agentId: 'build', workItemId: 'w2'});
  });

  it('keeps one session for the whole task for an agent that works for the whole task, on its own coding agent', async () => {
    const {service, sessionService} = setup();
    const onGemini = {...reviewer, agent: 'antigravity'};

    const first = await service.sessionFor(task, onGemini, item(1));
    const again = await service.sessionFor(task, onGemini, item(2));
    const none = await service.sessionFor(task, onGemini, null);

    expect(sessionService.createTaskSession.mock.calls).toEqual([
      [
        {
          projectId: 'p1',
          taskId: 't1',
          agentId: 'reviewer',
          workItemId: null,
          agent: 'antigravity',
        },
      ],
    ]);
    expect(again).toEqual(first);
    expect(none).toEqual(first);
    expect(first.workItemId).toBeNull();
  });

  it('refuses an agent that keeps a session per work item when there is no work item', async () => {
    const {service, sessionService} = setup();

    await expect(service.sessionFor(task, build, null)).rejects.toStrictEqual(
      new NoWorkItemSessionError(0),
    );
    expect(sessionService.createTaskSession).not.toHaveBeenCalled();
  });
});

describe('send', () => {
  it("sends to the named agent's session for the work item, tagged with it, without waiting for its turn", async () => {
    const own = session('s-build', 'build', 'w1');
    const {service, sessionService} = setup({sessions: [own]});

    expect(
      await service.send(task, build, item(1), 'Do it.', {
        from: 'Workflow',
        nodeId: 'do-it',
      }),
    ).toEqual(own);
    expect(sessionService.send.mock.calls).toEqual([
      [
        's-build',
        'Do it.',
        {source: {from: 'Workflow', nodeId: 'do-it'}, workItemId: 'w1'},
      ],
    ]);
  });

  it('sends the pictures with the text', async () => {
    const own = session('s-build', 'build', 'w1');
    const {service, sessionService} = setup({sessions: [own]});
    const shot = {mimeType: 'image/png', data: 'iVBORw0KGgo='};
    const source = {from: 'Workflow', nodeId: 'do-it'};

    await service.send(task, build, item(1), 'Like this.', source, [shot]);

    expect(sessionService.send.mock.calls).toEqual([
      ['s-build', 'Like this.', {source, workItemId: 'w1', images: [shot]}],
    ]);
  });

  it('says which work item it is about to an agent of the whole task', async () => {
    const shared = session('s-review', 'reviewer', null);
    const {service, sessionService} = setup({sessions: [shared]});
    const source = {from: 'Workflow', nodeId: 'review'};

    await service.send(task, reviewer, item(3), 'Review it.', source);
    await service.send(task, reviewer, null, 'Sum up.', source);

    expect(sessionService.send.mock.calls).toEqual([
      [
        's-review',
        'About W3, "Item 3":\n\nReview it.',
        {source, workItemId: 'w3'},
      ],
      ['s-review', 'Sum up.', {source, workItemId: null}],
    ]);
  });

  it("isn't broken by a send that fails", async () => {
    const {service, sessionService} = setup();
    sessionService.send.mockRejectedValueOnce(new Error('No agent.'));

    await expect(
      service.send(task, build, item(1), 'Do it.', {from: 'Workflow'}),
    ).resolves.toMatchObject({agentId: 'build', workItemId: 'w1'});
  });
});

describe('clearSession', () => {
  it("clears a named agent's session for the work item, and says so in the work item's story", async () => {
    const story = session('story-w1', null, 'w1');
    const {service, sessionService} = setup({
      sessions: [
        session('s-build-1', 'build', 'w1'),
        session('s-build-2', 'build', 'w2'),
        story,
      ],
    });

    await service.clearSession(build, item(1));

    expect(sessionService.clearSession.mock.calls).toEqual([['s-build-1']]);
    expect(sessionService.log.mock.calls).toEqual([
      ['story-w1', 'session_cleared', {agent: 'Build'}, 'w1'],
    ]);
    // The next Send to it starts a new one.
    expect(await service.sessionFor(task, build, item(1))).toMatchObject({
      id: 'made-4',
      agentId: 'build',
      workItemId: 'w1',
    });
  });

  it('clears the one session of an agent of the whole task, saying so on the work item it was cleared for', async () => {
    const {service, sessionService} = setup({
      sessions: [
        session('s-review', 'reviewer', null),
        session('story-w2', null, 'w2'),
      ],
    });

    await service.clearSession(reviewer, item(2));

    expect(sessionService.clearSession.mock.calls).toEqual([['s-review']]);
    expect(sessionService.log.mock.calls).toEqual([
      ['story-w2', 'session_cleared', {agent: 'Reviewer'}, 'w2'],
    ]);
  });

  it('does nothing for an agent with no session yet, or one of an item with no work item', async () => {
    const {service, sessionService} = setup();

    await service.clearSession(build, item(1));
    await service.clearSession(build, null);

    expect(sessionService.clearSession).not.toHaveBeenCalled();
    expect(sessionService.log).not.toHaveBeenCalled();
  });
});

describe('storyOf', () => {
  it("reuses the work item's story, the one session of it no agent works in, or makes it", async () => {
    const story = session('story-w1', null, 'w1');
    const {service, sessionService} = setup({
      sessions: [session('s-build', 'build', 'w1'), story],
    });

    expect(await service.storyOf(item(1))).toEqual(story);
    const made = await service.storyOf(item(2));

    expect(sessionService.createTaskSession.mock.calls).toEqual([
      [{projectId: 'p1', taskId: 't1', agentId: null, workItemId: 'w2'}],
    ]);
    expect(made).toMatchObject({agentId: null, workItemId: 'w2'});
  });

  it("doesn't take a named agent's session for the story", async () => {
    const {service, sessionService} = setup({
      sessions: [session('s-build', 'build', 'w1')],
    });

    await service.storyOf(item(1));

    expect(sessionService.createTaskSession).toHaveBeenCalledWith({
      projectId: 'p1',
      taskId: 't1',
      agentId: null,
      workItemId: 'w1',
    });
  });
});

describe('sessionOptions', () => {
  const instructions = (forItem: boolean) =>
    agentInstructions({
      agentName: forItem ? 'Build' : 'Reviewer',
      project,
      task: {key: 'TUK-12', title: 'Sessions', combinedFolder: '/wt/TUK-12'},
      item: forItem ? {number: 1, folder: '/wt/TUK-12/W1'} : null,
    });

  it("starts an agent of a work item in the work item's folder, reaching the combined folder and the project's, told tukod's part and then its role only, in its mode", async () => {
    const {service} = setup();

    const options = await service.sessionOptions(record('build', 'w1'));

    expect(options.cwd).toBe('/wt/TUK-12/W1');
    expect(options.additionalDirectories).toEqual([
      '/wt/TUK-12',
      '/work/tukod',
      '/work/docs',
    ]);
    // Its mode, model and effort are the session scope's to set.
    expect('mode' in options).toBe(false);
    expect(options.canUseTool).toBeUndefined();
    expect(options.systemPrompt?.mode).toBe('append');
    // The project, the task and the work item come only from what its
    // Sends say.
    expect(options.systemPrompt?.text).toBe(
      `${instructions(true)}\n\n## Your role as Build\nYou build work items.`,
    );
    expect(options.tools?.map(t => t.name)).toContain('send_to_combined');
  });

  it("starts an agent of the whole task in the combined folder, with the agent's own defaults and no role when it has none", async () => {
    const {service} = setup();

    const options = await service.sessionOptions(record('reviewer', null));

    expect(options.cwd).toBe('/wt/TUK-12');
    expect(options.additionalDirectories).toEqual([
      '/work/tukod',
      '/work/docs',
    ]);
    expect('mode' in options).toBe(false);
    expect(options.canUseTool).toBeUndefined();
    expect(options.systemPrompt?.text).toBe(instructions(false));
    expect(options.tools?.map(t => t.name)).not.toContain('send_to_combined');
  });

  it('refuses once the combined folder or the work item folder is gone', async () => {
    const noCombined = setup({taskChanges: {worktreePath: null}});
    const noFolder = setup({items: [item(1, {worktreePath: null})]});

    await expect(
      noCombined.service.sessionOptions(record('build', 'w1')),
    ).rejects.toStrictEqual(new NoWorktreeError('TUK-12'));
    await expect(
      noFolder.service.sessionOptions(record('build', 'w1')),
    ).rejects.toStrictEqual(new NoWorktreeError('W1 of TUK-12'));
  });

  it("refuses a project's chat, a work item's story, and an agent the board doesn't have", async () => {
    const {service} = setup();

    await expect(
      service.sessionOptions(record(null, null, null)),
    ).rejects.toStrictEqual(new NotAnAgentSessionError('s1'));
    await expect(
      service.sessionOptions(record(null, 'w1')),
    ).rejects.toStrictEqual(new NotAnAgentSessionError('s1'));
    await expect(
      service.sessionOptions(record('ghost', 'w1')),
    ).rejects.toStrictEqual(new AgentNotFoundError('ghost'));
  });
});

describe('previewSend', () => {
  it("shows a Send as a work item gets it: tukod's part and its agent's, as its session starts with them, and the message with the work item's blanks filled", async () => {
    const {service} = setup();

    const preview = await service.previewSend('board', 'do-it', 1);
    const started = await service.sessionOptions(record('build', 'w1'));

    expect(preview.tukod).toBe(
      agentInstructions({
        agentName: 'Build',
        project,
        task: {key: 'TUK-12', title: 'Sessions', combinedFolder: '/wt/TUK-12'},
        item: {number: 1, folder: '/wt/TUK-12/W1'},
      }),
    );
    expect(`${preview.tukod}\n\n${preview.agent}`).toBe(
      started.systemPrompt?.text,
    );
    expect(preview.agent).toBe('## Your role as Build\nYou build work items.');
    // What only its event says stays a blank.
    expect(preview.message).toBe('Do W1, "Item 1", for TUK-12. {comment}');
  });

  it("fills a message's project, rules, task and item blocks with their text as it is now", async () => {
    const {service} = setup();
    const blocks = await service.contextBlocks(task, item(2));

    const preview = await service.previewSend('board', 'with-context', 2);

    expect(blocks).toEqual({
      project: '# Project: tukod',
      rules: '# Rules of tukod\n- Never call Xero',
      task: await service.contextBlocks(task, null).then(b => b.task),
      item: await service.describeWorkItem('t1', 2),
    });
    expect(blocks.task.startsWith('# Task TUK-12: Sessions\n')).toBe(true);
    expect(blocks.item.startsWith('# W2 of TUK-12\nTitle: Item 2\n')).toBe(
      true,
    );
    expect(preview.message).toBe(
      [blocks.project, blocks.rules, blocks.task, blocks.item, 'Do W2.'].join(
        '\n\n',
      ),
    );
    expect((await service.contextBlocks(task, null)).item).toBe('');
  });

  it('says which work item a message to an agent of the whole task is about, as it gets it', async () => {
    const {service} = setup();

    const preview = await service.previewSend('board', 'review-it', 2);

    expect(preview.message).toBe('About W2, "Item 2":\n\nReview it.');
    expect(preview.agent).toBe('');
  });

  it('shows only the role and the message as written, without a work item to say them of', async () => {
    const {service} = setup();

    expect(await service.previewSend('saved', 'do-it', 1)).toEqual({
      tukod: null,
      agent: '## Your role as Build\nYou build work items.',
      message: 'Do W{item.number}, "{item.title}", for {task.key}. {comment}',
    });
    expect(await service.previewSend('board', 'review-it')).toEqual({
      tukod: null,
      agent: '',
      message: 'Review it.',
    });
  });

  it('refuses a node that is no Send, a work item the task lacks, and a workflow that does not exist', async () => {
    const {service} = setup();

    await expect(service.previewSend('board', 'end', 1)).rejects.toStrictEqual(
      new NodeNotFoundError('end'),
    );
    await expect(
      service.previewSend('board', 'do-it', 9),
    ).rejects.toStrictEqual(new WorkItemNotFoundError(9));
    await expect(service.previewSend('nope', 'do-it')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });
});

describe('getWorkItemEvents', () => {
  it("tells a work item's story in order across its sessions, naming each by its named agent, and the story as tukod", async () => {
    const {service} = setup({
      sessions: [
        session('story-w2', null, 'w2'),
        session('s-build', 'build', 'w2'),
        session('s-review', 'reviewer', null),
      ],
      events: [
        event('story-w2', 1, 1, 'moved', {
          from: 'To do',
          to: 'In progress',
          by: 'workflow',
        }),
        event('story-w2', 2, 1, 'workflow_ran', {
          event: 'start',
          nodes: ['start', 'go'],
        }),
        event('s-build', 1, 2, 'prompt', {text: 'Do W2.'}),
        event('s-build', 2, 3, 'usage', {used: 10}),
        event('s-build', 3, 4, 'message', {text: 'Done.'}),
        event('s-review', 1, 5, 'prompt', {text: 'Review W2.'}),
        event('story-w2', 3, 6, 'turn_stuck', {
          agent: 'Reviewer',
          message: 'it refused',
        }),
        event('s-gone', 1, 7, 'message', {text: 'From long ago.'}),
        event('story-w2', 4, 8, 'session_cleared', {agent: 'Build'}),
      ],
    });

    expect(await service.getWorkItemEvents('t1', 2)).toBe(
      [
        'Events 1–7 of 7 of W2:',
        '1. 2026-12-02 09:00:01Z [tukod] moved from "To do" to "In progress", by workflow',
        '2. 2026-12-02 09:00:02Z [Build] told: Do W2.',
        '3. 2026-12-02 09:00:04Z [Build] said: Done.',
        '4. 2026-12-02 09:00:05Z [Reviewer] told: Review W2.',
        '5. 2026-12-02 09:00:06Z [tukod] got stuck: it refused',
        '6. 2026-12-02 09:00:07Z [tukod] said: From long ago.',
        "7. 2026-12-02 09:00:08Z [tukod] the workflow cleared Build's session: its next message starts a new conversation",
      ].join('\n'),
    );
  });

  it('gives the last 50 with no range, 50 from where it starts, up to where it ends, or the range asked for, both ends included', async () => {
    const many = Array.from({length: 60}, (_, n) =>
      event('s-build', n + 1, n, 'prompt', {text: `p${n + 1}`}),
    );
    const {service} = setup({
      sessions: [session('s-build', 'build', 'w2')],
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

describe('sendToWorkItem', () => {
  it('sends it to the named agent that worked on the other work item last, saying who it is from, tagged with that work item', async () => {
    const {service, sessionService} = setup({
      sessions: [
        session('s-build', 'build', 'w2'),
        session('s-fix', 'fixer', 'w2'),
        session('story-w2', null, 'w2'),
      ],
    });

    await service.sendToWorkItem('t1', 1, 2, ' Renamed the table. ');
    await service.sendToWorkItem('t1', null, 2, 'Rebased.');

    expect(sessionService.send.mock.calls).toEqual([
      [
        's-fix',
        'A message from the agent working on W1:\n\nRenamed the table.',
        {workItemId: 'w2'},
      ],
      [
        's-fix',
        'A message from an agent working on the task:\n\nRebased.',
        {workItemId: 'w2'},
      ],
    ]);
  });

  it('refuses your own work item, one no agent worked on, and one the task lacks', async () => {
    const {service, sessionService} = setup({
      sessions: [session('story-w2', null, 'w2')],
    });

    await expect(service.sendToWorkItem('t1', 2, 2, 'x')).rejects.toStrictEqual(
      new OwnWorkItemError(2),
    );
    await expect(service.sendToWorkItem('t1', 1, 2, 'x')).rejects.toStrictEqual(
      new NoWorkItemSessionError(2),
    );
    await expect(service.sendToWorkItem('t1', 1, 9, 'x')).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(sessionService.send).not.toHaveBeenCalled();
  });
});

describe('askWorkItem', () => {
  const asked =
    'A message from the agent working on W1, who waits for your answer:\n\nWhich table?\n\nWhat you say last this turn goes back to them as your answer.';

  it('asks the named agent that worked on it last, saying it waits, and answers with what it said last in that turn', async () => {
    const {service, sessionService} = setup({
      sessions: [
        session('s-build', 'build', 'w2'),
        session('s-fix', 'fixer', 'w2'),
      ],
      events: [
        event('s-fix', 1, 1, 'message', {text: 'Something before.'}),
        event('s-fix', 2, 2, 'prompt', {text: asked}),
        event('s-fix', 3, 3, 'message', {text: 'Looking.'}),
        event('s-fix', 4, 4, 'message', {text: ' The facts table. '}),
        event('s-build', 5, 5, 'message', {text: 'Not this one.'}),
        // The workflow started its next turn already.
        event('s-fix', 6, 6, 'prompt', {text: 'Hand it over.'}),
        event('s-fix', 7, 7, 'message', {text: 'Handed over.'}),
      ],
    });
    sessionService.send.mockResolvedValue('end_turn');

    expect(await service.askWorkItem('t1', 1, 2, ' Which table? ')).toBe(
      "W2's agent answered:\n\nThe facts table.",
    );
    expect(sessionService.send.mock.calls).toEqual([
      ['s-fix', asked, {workItemId: 'w2'}],
    ]);
    expect(sessionService.listEvents).toHaveBeenCalledWith('s-fix');
  });

  it('says when the turn ended without an answer, failed, was stopped, or ended otherwise', async () => {
    const quiet = setup({
      sessions: [session('s-build', 'build', 'w2')],
      events: [
        event('s-build', 1, 1, 'message', {text: 'An old answer.'}),
        event('s-build', 2, 2, 'prompt', {text: asked}),
      ],
    });
    quiet.sessionService.send.mockResolvedValue('end_turn');
    expect(await quiet.service.askWorkItem('t1', 1, 2, 'Which table?')).toBe(
      "W2's agent ended its turn without an answer.",
    );
    // Its log has no turn for the question: nothing it said answers it.
    const unlogged = setup({
      sessions: [session('s-build', 'build', 'w2')],
      events: [event('s-build', 1, 1, 'message', {text: 'An old answer.'})],
    });
    unlogged.sessionService.send.mockResolvedValue('end_turn');
    expect(await unlogged.service.askWorkItem('t1', 1, 2, 'Which table?')).toBe(
      "W2's agent ended its turn without an answer.",
    );

    const {service, sessionService} = setup({
      sessions: [session('s-build', 'build', 'w2')],
    });
    sessionService.send.mockRejectedValueOnce(new Error('It crashed.'));
    sessionService.send.mockResolvedValueOnce('cancelled');
    sessionService.send.mockResolvedValueOnce('max_tokens');
    sessionService.send.mockResolvedValueOnce('end_turn');
    const ask = () => service.askWorkItem('t1', 1, 2, 'Which table?');

    expect(await ask()).toBe("W2's agent's turn failed before it answered.");
    expect(await ask()).toBe("W2's agent was stopped before it answered.");
    expect(await ask()).toBe(
      `W2's agent's turn ended with "max_tokens" before it answered.`,
    );
    expect(await ask()).toBe("W2's agent ended its turn without an answer.");
  });

  it('gives up after the time it waits', async () => {
    vi.useFakeTimers();
    const {service} = setup({sessions: [session('s-build', 'build', 'w2')]});
    let said: string | null = null;

    const asking = service
      .askWorkItem('t1', 1, 2, 'Which table?', 10)
      .then(text => {
        said = text;
      });
    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
    expect(said).toBeNull();
    await vi.advanceTimersByTimeAsync(1);
    await asking;

    expect(said).toBe(
      'No answer from W2 after 10 minutes. Its agent still gets your message; what it says will be in get_work_item_events.',
    );
  });

  it('refuses one that waits on it already, even through others, until that wait ends', async () => {
    const {service, sessionService, watchers} = setup({
      sessions: [
        session('s-1', 'build', 'w1'),
        session('s-2', 'build', 'w2'),
        session('s-3', 'build', 'w3'),
      ],
    });
    let answer = () => {};
    sessionService.send.mockImplementationOnce(
      () =>
        new Promise(resolve => {
          answer = () => resolve('end_turn');
        }),
    );

    // W1 waits on W2, and W2 on W3.
    const one = service.askWorkItem('t1', 1, 2, 'Which table?');
    await vi.waitFor(() =>
      expect(sessionService.send).toHaveBeenCalledTimes(1),
    );
    void service.askWorkItem('t1', 2, 3, 'Which file?');
    await vi.waitFor(() =>
      expect(sessionService.send).toHaveBeenCalledTimes(2),
    );

    await expect(service.askWorkItem('t1', 3, 1, 'x')).rejects.toStrictEqual(
      new WaitLoopError(1),
    );
    await expect(service.waitForWorkItem('t1', 2, 1)).rejects.toStrictEqual(
      new WaitLoopError(1),
    );
    expect(sessionService.send).toHaveBeenCalledTimes(2);
    expect(watchers.size).toBe(0);
    // A task-wide agent waits on nobody's behalf, and nobody waits on it.
    void service.askWorkItem('t1', null, 1, 'From the task.');
    await vi.waitFor(() =>
      expect(sessionService.send).toHaveBeenCalledTimes(3),
    );

    answer();
    await one;
    void service.askWorkItem('t1', 3, 1, 'Now?');
    await vi.waitFor(() =>
      expect(sessionService.send).toHaveBeenCalledTimes(4),
    );
  });

  it('refuses your own work item, one no agent worked on, and one the task lacks', async () => {
    const {service, sessionService} = setup({
      sessions: [session('story-w2', null, 'w2')],
    });

    await expect(service.askWorkItem('t1', 2, 2, 'x')).rejects.toStrictEqual(
      new OwnWorkItemError(2),
    );
    await expect(service.askWorkItem('t1', 1, 2, 'x')).rejects.toStrictEqual(
      new NoWorkItemSessionError(2),
    );
    await expect(service.askWorkItem('t1', 1, 9, 'x')).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(sessionService.send).not.toHaveBeenCalled();
  });
});

describe('waitForWorkItem', () => {
  it('waits until its agents are idle, then stops watching', async () => {
    const working = session('s-build', 'build', 'w2', {status: 'working'});
    const {service, change, watchers} = setup({sessions: [working]});

    let said: string | null = null;
    const waiting = service.waitForWorkItem('t1', 1, 2).then(text => {
      said = text;
    });
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({sessions: [{...working, status: 'idle', queued: ['Next']}]});
    await Promise.resolve();
    expect(said).toBeNull();
    change({
      items: [item(1), item(2, {columnId: 'review'}), item(3)],
      sessions: [{...working, status: 'idle'}],
    });
    await waiting;

    expect(said).toBe('W2\'s agents are idle now, in "Review".');
    expect(watchers.size).toBe(0);
  });

  it('waits until it is in the column named, whatever its case', async () => {
    const {service, change, watchers} = setup();

    const waiting = service.waitForWorkItem('t1', 1, 2, ' review ');
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({items: [item(1), item(2, {columnId: 'review'}), item(3)]});

    expect(await waiting).toBe('W2 is in "Review" now.');
  });

  it('gives up after the time it waits, saying where the work item is', async () => {
    vi.useFakeTimers();
    const {service, watchers} = setup({
      sessions: [session('s-build', 'build', 'w2', {status: 'working'})],
    });

    const idle = service.waitForWorkItem('t1', 1, 2, undefined, 10);
    const inColumn = service.waitForWorkItem('t1', 1, 2, 'Done', 10);
    await vi.advanceTimersByTimeAsync(0);
    expect(watchers.size).toBe(2);
    await vi.advanceTimersByTimeAsync(10 * 60_000 - 1);
    expect(watchers.size).toBe(2);
    await vi.advanceTimersByTimeAsync(1);

    expect(await idle).toBe(
      'W2\'s agents are still working after 10 minutes, in "In progress".',
    );
    expect(await inColumn).toBe(
      'W2 is still in "In progress" after 10 minutes.',
    );
    expect(watchers.size).toBe(0);
  });

  it('says when the work item is removed while it waits', async () => {
    const {service, change, watchers} = setup({
      sessions: [session('s-build', 'build', 'w2', {status: 'working'})],
    });

    const waiting = service.waitForWorkItem('t1', 1, 2);
    await vi.waitFor(() => expect(watchers.size).toBe(1));
    change({items: [item(1), item(3)]});

    expect(await waiting).toBe('W2 was removed.');
  });

  it('refuses your own work item, a column the board lacks, and a work item the task lacks', async () => {
    const {service, watchers} = setup();

    await expect(service.waitForWorkItem('t1', 1, 1)).rejects.toStrictEqual(
      new OwnWorkItemError(1),
    );
    await expect(
      service.waitForWorkItem('t1', 1, 2, 'Shipped'),
    ).rejects.toStrictEqual(
      new UnknownColumnError('Shipped', [
        'To do',
        'In progress',
        'Review',
        'Done',
      ]),
    );
    await expect(service.waitForWorkItem('t1', 1, 9)).rejects.toStrictEqual(
      new WorkItemNotFoundError(9),
    );
    expect(watchers.size).toBe(0);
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
    }));
    const scopes = sessionScopes(services);
    expect(services).not.toHaveBeenCalled();

    expect(
      await scopes.sessionOptions({
        ...record(null, null, null),
        mode: 'plan',
        agent: 'antigravity',
      }),
    ).toEqual({cwd: '/work/tukod', mode: 'plan'});
    expect(projectService.sessionOptions).toHaveBeenCalledWith('p1', 's1');
    expect(await scopes.sessionOptions(record('build', 'w1'))).toMatchObject({
      cwd: '/wt/TUK-12/W1',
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
