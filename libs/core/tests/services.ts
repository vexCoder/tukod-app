// Every core service, wired on one database the way the app's container does.
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import type {Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {Shell} from '@tukod/infra-shell';
import {
  AgentHost,
  AgentSessionService,
  BoardEvents,
  BoardService,
  FactService,
  GoalService,
  GraphRunner,
  type LiveSession,
  Locks,
  MilestoneService,
  ProjectService,
  QuestionService,
  SessionService,
  sessionScopes,
  TagService,
  TaskService,
  TestCaseService,
  WorkflowService,
  WorkItemService,
  WorktreeService,
} from '../src/index';

export interface ServicesOptions {
  /** The agent program sessions run in. Defaults to a fake one. */
  agent?: Agent;
  /**
   * Where tasks' folders go. Defaults to one in the system's temp folder;
   * a test that makes tasks gives its own.
   */
  worktreeRoot?: string;
}

/**
 * Stands in for a service made later: calls go to it once it's made. The
 * services ask each other things only once they work, as the container's
 * do.
 */
function later<T extends object>(get: () => T | null): T {
  return new Proxy({} as T, {
    get(_, key) {
      const target = get();
      if (target === null) throw new Error(`Not made yet: ${String(key)}`);
      const value = Reflect.get(target, key) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export function servicesFor(
  db: Database,
  {
    agent = new FakeAgent(),
    worktreeRoot = join(tmpdir(), 'tukod-test-worktrees'),
  }: ServicesOptions = {},
) {
  const repositories = {
    projectRepository: db.projects,
    counterRepository: db.counters,
    factRepository: db.facts,
    tagRepository: db.tags,
    workflowRepository: db.workflows,
    columnRepository: db.columns,
    workflowAgentRepository: db.workflowAgents,
    workflowNodeRepository: db.workflowNodes,
    wireRepository: db.wires,
    taskRepository: db.tasks,
    questionRepository: db.questions,
    milestoneRepository: db.milestones,
    goalRepository: db.goals,
    workItemRepository: db.workItems,
    testCaseRepository: db.testCases,
    sessionRepository: db.sessions,
    sessionEventRepository: db.sessionEvents,
  };
  const git = new Git();
  const shell = new Shell();
  const locks = new Locks();
  const boardEvents = new BoardEvents();

  let projectService: ProjectService | null = null;
  let agentSessionService: AgentSessionService | null = null;
  let graphRunner: GraphRunner | null = null;
  let boardService: BoardService | null = null;
  let taskService: TaskService | null = null;
  const lazy = {
    projectService: later(() => projectService),
    agentSessionService: later(() => agentSessionService),
    graphRunner: later(() => graphRunner),
    boardService: later(() => boardService),
    taskService: later(() => taskService),
  };

  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  const workflowService = new WorkflowService(repositories);
  const milestoneService = new MilestoneService(repositories);
  const goalService = new GoalService(repositories);
  const worktreeService = new WorktreeService({
    ...repositories,
    git,
    shell,
    locks,
    worktreeRoot,
  });
  const agentHost = new AgentHost<LiveSession>({
    agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
  });
  const sessionService = new SessionService({
    ...repositories,
    sessionScopes: sessionScopes(() => ({
      projectService: lazy.projectService,
      agentSessionService: lazy.agentSessionService,
    })),
    agentHost,
  });
  const workItemService = new WorkItemService({
    ...repositories,
    workflowService,
    boardEvents,
    worktreeService,
    sessionService,
    graphRunner: lazy.graphRunner,
  });
  const questionService = new QuestionService({
    ...repositories,
    sessionService,
    graphRunner: lazy.graphRunner,
  });
  const testCaseService = new TestCaseService({
    ...repositories,
    sessionService,
    boardEvents,
  });
  taskService = new TaskService({
    ...repositories,
    workflowService,
    sessionService,
    worktreeService,
    graphRunner: lazy.graphRunner,
    git,
    locks,
  });
  const textServices = {
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    tagService,
  };
  graphRunner = new GraphRunner({
    ...repositories,
    taskService,
    workflowService,
    sessionService,
    agentSessionService: lazy.agentSessionService,
    worktreeService,
    boardEvents,
    locks,
  });
  boardService = new BoardService({
    ...repositories,
    workflowService,
    sessionService,
    agentSessionService: lazy.agentSessionService,
    graphRunner,
    boardEvents,
  });
  projectService = new ProjectService({
    ...repositories,
    ...textServices,
    git,
    factService,
    taskService,
    boardService,
    sessionService,
  });
  agentSessionService = new AgentSessionService({
    ...repositories,
    ...textServices,
    projectService,
    taskService,
    sessionService,
    worktreeService,
    boardService,
    graphRunner,
  });
  const stopListening = graphRunner.listen();
  return {
    projectService,
    factService,
    tagService,
    workflowService,
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    testCaseService,
    sessionService,
    boardService,
    agentSessionService,
    graphRunner,
    worktreeService,
    agentHost,
    boardEvents,
    stopListening,
  };
}
