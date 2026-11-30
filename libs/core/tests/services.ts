// Every core service, wired on one database the way the app's container does.
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import type {Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {Shell} from '@tukod/infra-shell';
import {
  ActionService,
  AgentHost,
  BoardEvents,
  BoardService,
  FactService,
  GoalService,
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
  WorkItemSessionService,
} from '../src/index';

export interface ServicesOptions {
  /** The agent program sessions run in. Defaults to a fake one. */
  agent?: Agent;
  /**
   * Where tasks' worktrees go. Defaults to one in the system's temp folder;
   * a test that makes tasks gives its own.
   */
  worktreeRoot?: string;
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
    transitionRepository: db.transitions,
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
  const factService = new FactService(repositories);
  const tagService = new TagService(repositories);
  const workflowService = new WorkflowService(repositories);
  const milestoneService = new MilestoneService(repositories);
  const goalService = new GoalService(repositories);
  const workItemService = new WorkItemService({
    ...repositories,
    workflowService,
    boardEvents,
  });
  const agentHost = new AgentHost<LiveSession>({
    agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
  });
  // Made below; sessions ask for them only once they start.
  let projectService: ProjectService | null = null;
  let workItemSessionService: WorkItemSessionService | null = null;
  const sessionService = new SessionService({
    ...repositories,
    sessionScopes: sessionScopes(() => ({
      projectService: projectService as ProjectService,
      workItemSessionService: workItemSessionService as WorkItemSessionService,
    })),
    agentHost,
  });
  const questionService = new QuestionService({
    ...repositories,
    sessionService,
  });
  const testCaseService = new TestCaseService({
    ...repositories,
    sessionService,
    boardEvents,
  });
  const taskService = new TaskService({
    ...repositories,
    workflowService,
    sessionService,
    git,
    locks,
    worktreeRoot,
  });
  const actionService = new ActionService({...repositories, shell});
  const boardService = new BoardService({
    ...repositories,
    workflowService,
    actionService,
    sessionService,
    locks,
    boardEvents,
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
  projectService = new ProjectService({
    ...repositories,
    ...textServices,
    git,
    factService,
    taskService,
    boardService,
  });
  workItemSessionService = new WorkItemSessionService({
    ...repositories,
    ...textServices,
    projectService,
    taskService,
    sessionService,
    boardService,
  });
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
    actionService,
    boardService,
    workItemSessionService,
    agentHost,
    boardEvents,
  };
}
