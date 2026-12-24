// Every core service, wired on one database the way the app's container does.
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import type {Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import type {Database} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {
  AgentHost,
  AgentSessionService,
  AppSettingsService,
  BoardEvents,
  ProjectEvents,
  BoardService,
  WorkflowEvents,
  CodingAgentService,
  EnvService,
  FactService,
  GoalService,
  GraphRunner,
  type LiveSession,
  Locks,
  CodeCommentService,
  MilestoneService,
  NodeFolderAccess,
  ProjectFileService,
  ProjectService,
  QuestionService,
  RunningSessionService,
  SearchService,
  ScratchService,
  SentFileService,
  SessionService,
  sessionScopes,
  LabelService,
  TaskFilesService,
  TaskLinkService,
  TaskService,
  TestCaseService,
  WorkflowService,
  WorkItemService,
  WorkItemTurns,
  WorktreeService,
} from '../src/index';

export interface ServicesOptions {
  /** The agent program sessions run in. Defaults to a fake one. */
  agent?: Agent;
  /**
   * Where tasks' folders go until Settings says otherwise. Defaults to one
   * in the system's temp folder; a test that makes tasks gives its own.
   */
  worktreeRoot?: string;
  /** Where files sent with messages are kept. */
  sentFileRoot?: string;
  /** Where tasks' scratch folders go. Defaults to one beside `worktreeRoot`. */
  scratchRoot?: string;
  /** tukod's own folder, where a chat with no project runs. */
  homeDir?: string;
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
    homeDir = join(tmpdir(), 'tukod-test-home'),
    sentFileRoot = join(tmpdir(), 'tukod-test-sent-files'),
    scratchRoot = `${worktreeRoot}-scratch`,
  }: ServicesOptions = {},
) {
  const repositories = {
    projectRepository: db.projects,
    counterRepository: db.counters,
    factRepository: db.facts,
    labelRepository: db.labels,
    envRepository: db.envs,
    projectFileRepository: db.projectFiles,
    fileVersionRepository: db.fileVersions,
    workflowRepository: db.workflows,
    columnRepository: db.columns,
    workflowAgentRepository: db.workflowAgents,
    workflowNodeRepository: db.workflowNodes,
    wireRepository: db.wires,
    taskRepository: db.tasks,
    questionRepository: db.questions,
    milestoneRepository: db.milestones,
    codeCommentRepository: db.codeComments,
    goalRepository: db.goals,
    workItemRepository: db.workItems,
    testCaseRepository: db.testCases,
    sessionRepository: db.sessions,
    sessionEventRepository: db.sessionEvents,
    codingAgentRepository: db.codingAgents,
    appSettingsRepository: db.appSettings,
  };
  const git = new Git();
  const locks = new Locks();
  const boardEvents = new BoardEvents();
  const workflowEvents = new WorkflowEvents();
  const projectEvents = new ProjectEvents();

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
  const labelService = new LabelService(repositories);
  const workflowService = new WorkflowService(repositories);
  const milestoneService = new MilestoneService({
    ...repositories,
    boardEvents,
  });
  const codeCommentService = new CodeCommentService({
    ...repositories,
    boardEvents,
  });
  const goalService = new GoalService({...repositories, boardEvents});
  const appSettingsService = new AppSettingsService({
    ...repositories,
    folderAccess: new NodeFolderAccess(),
    worktreeRoot,
  });
  const taskFilesService = new TaskFilesService({
    ...repositories,
    git,
    locks,
    boardEvents,
  });
  const envService = new EnvService({...repositories, git, taskFilesService});
  const projectFileService = new ProjectFileService({
    ...repositories,
    git,
    taskFilesService,
  });
  const worktreeService = new WorktreeService({
    ...repositories,
    git,
    locks,
    appSettingsService,
    taskFilesService,
  });
  const sentFileService = new SentFileService({sentFileRoot});
  const scratchService = new ScratchService({scratchRoot});
  const agentHost = new AgentHost<LiveSession>({
    agentStarter: {agentId: 'fake', start: () => Promise.resolve(agent)},
  });
  const codingAgentService = new CodingAgentService({
    ...repositories,
    agentHost,
    agentCatalog: {list: () => [{id: 'fake', name: 'Fake'}]},
  });
  const sessionService = new SessionService({
    ...repositories,
    sessionScopes: sessionScopes(() => ({
      projectService: lazy.projectService,
      agentSessionService: lazy.agentSessionService,
      codingAgentService,
      sentFileService,
    })),
    agentHost,
    sentFileService,
  });
  const workItemService = new WorkItemService({
    ...repositories,
    boardEvents,
  });
  const questionService = new QuestionService({
    ...repositories,
    sessionService,
    graphRunner: lazy.graphRunner,
    boardEvents,
    locks,
  });
  const testCaseService = new TestCaseService({
    ...repositories,
    sessionService,
    boardEvents,
  });
  const taskLinkService = new TaskLinkService({
    ...repositories,
    workflowService,
  });
  taskService = new TaskService({
    ...repositories,
    workflowService,
    worktreeService,
    taskFilesService,
    taskLinkService,
    graphRunner: lazy.graphRunner,
    sessionService,
    boardEvents,
    git,
    locks,
    sentFileService,
    scratchService,
  });
  const textServices = {
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    labelService,
    taskLinkService,
    codeCommentService,
  };
  const workItemTurns = new WorkItemTurns({
    ...repositories,
    sessionService,
    worktreeService,
    boardEvents,
    locks,
  });
  graphRunner = new GraphRunner({
    ...repositories,
    taskService,
    workflowService,
    sessionService,
    agentSessionService: lazy.agentSessionService,
    worktreeService,
    workItemTurns,
    boardEvents,
    locks,
  });
  boardService = new BoardService({
    ...repositories,
    taskService,
    workflowService,
    sessionService,
    codingAgentService,
    workItemService,
    worktreeService,
    graphRunner,
    workItemTurns,
    boardEvents,
  });
  projectService = new ProjectService({
    ...repositories,
    ...textServices,
    git,
    factService,
    envService,
    projectFileService,
    taskService,
    taskFilesService,
    boardService,
    sessionService,
    workflowEvents,
    projectEvents,
    boardEvents,
    homeDir,
  });
  agentSessionService = new AgentSessionService({
    ...repositories,
    ...textServices,
    projectService,
    taskService,
    taskFilesService,
    scratchService,
    sessionService,
    boardService,
  });
  const runningSessionService = new RunningSessionService({
    ...repositories,
    sessionService,
  });
  const stopRunning = runningSessionService.listen();
  const stopGraph = graphRunner.listen();
  const stopLogins = codingAgentService.watchLogins(sessionService);
  const stopListening = () => {
    stopGraph();
    stopRunning();
    stopLogins();
  };
  return {
    projectService,
    factService,
    labelService,
    workflowService,
    taskService,
    taskLinkService,
    codeCommentService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    testCaseService,
    sessionService,
    boardService,
    agentSessionService,
    graphRunner,
    workItemTurns,
    worktreeService,
    taskFilesService,
    envService,
    projectFileService,
    sentFileService,
    agentHost,
    codingAgentService,
    appSettingsService,
    searchService: new SearchService({searchRepository: db.search}),
    runningSessionService,
    boardEvents,
    workflowEvents,
    projectEvents,
    stopListening,
  };
}
