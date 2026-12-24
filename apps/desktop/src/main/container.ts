import {
  AgentHost,
  AgentSessionService,
  AppSettingsService,
  BoardEvents,
  BoardService,
  CodingAgentService,
  EnvService,
  FactService,
  GoalService,
  GraphRunner,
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
  ProjectEvents,
  WorkflowEvents,
  WorkflowService,
  WorkItemService,
  WorkItemTurns,
  WorktreeService,
  type AgentStarter,
  type CodingAgentCatalog,
  type FolderAccess,
  type LiveSession,
  type SessionScopes,
} from '@tukod/core';
import {
  openDatabase,
  type AppSettingsRepository,
  type CodingAgentRepository,
  type ColumnRepository,
  type CounterRepository,
  type Database,
  type EnvRepository,
  type FactRepository,
  type FileVersionRepository,
  type GoalRepository,
  type CodeCommentRepository,
  type MilestoneRepository,
  type ProjectFileRepository,
  type ProjectRepository,
  type QuestionRepository,
  type SearchRepository,
  type SessionEventRepository,
  type SessionRepository,
  type LabelRepository,
  type TaskRepository,
  type TestCaseRepository,
  type WireRepository,
  type WorkflowAgentRepository,
  type WorkflowNodeRepository,
  type WorkflowRepository,
  type WorkItemRepository,
} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {
  asClass,
  asFunction,
  asValue,
  createContainer,
  InjectionMode,
  type AwilixContainer,
} from 'awilix';
import type {
  ApiContext,
  FileShower,
  FolderPicker,
  Logger,
  WindowControls,
} from '../api/trpc/trpc.context';

/**
 * Everything the app wires together, by the name each part asks for. It holds
 * all of the API's context, so the cradle is what every tRPC call gets.
 */
export interface Cradle extends ApiContext {
  graphRunner: GraphRunner;
  workItemTurns: WorkItemTurns;
  database: Database;
  git: Git;
  locks: Locks;
  boardEvents: BoardEvents;
  workflowEvents: WorkflowEvents;
  projectEvents: ProjectEvents;
  worktreeRoot: string;
  homeDir: string;
  sentFileRoot: string;
  scratchRoot: string;
  scratchService: ScratchService;
  projectRepository: ProjectRepository;
  counterRepository: CounterRepository;
  factRepository: FactRepository;
  envRepository: EnvRepository;
  projectFileRepository: ProjectFileRepository;
  fileVersionRepository: FileVersionRepository;
  labelRepository: LabelRepository;
  workflowRepository: WorkflowRepository;
  columnRepository: ColumnRepository;
  workflowAgentRepository: WorkflowAgentRepository;
  workflowNodeRepository: WorkflowNodeRepository;
  wireRepository: WireRepository;
  taskRepository: TaskRepository;
  questionRepository: QuestionRepository;
  milestoneRepository: MilestoneRepository;
  codeCommentRepository: CodeCommentRepository;
  goalRepository: GoalRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  sessionScopes: SessionScopes;
  agentStarter: AgentStarter;
  agentHost: AgentHost<LiveSession>;
  codingAgentRepository: CodingAgentRepository;
  agentCatalog: CodingAgentCatalog;
  appSettingsRepository: AppSettingsRepository;
  folderAccess: FolderAccess;
  searchRepository: SearchRepository;
}

export interface AppContainerOptions {
  databasePath: string;
  /** tukod's version, as About shows it. */
  appVersion: string;
  /** Where tasks' worktrees go, outside every repo, until Settings says otherwise. */
  worktreeRoot: string;
  /** tukod's own folder, where a chat with no project runs. */
  homeDir: string;
  /** Where the files sent with messages are kept. */
  sentFileRoot: string;
  /** Where tasks' scratch folders go, outside every repo. */
  scratchRoot: string;
  /** The platform's own, like Electron's dialog. */
  folderPicker: FolderPicker;
  /** The platform's own, like Electron's shell. */
  fileShower: FileShower;
  /** The window's own buttons, like Electron's window. */
  windowControls: WindowControls;
  logger: Logger;
  /** Starts each coding agent's program that sessions run in. */
  agentStarter: AgentStarter;
  /** The coding agents it can start. */
  agentCatalog: CodingAgentCatalog;
}

/**
 * Opens the database file, wires the app's parts, saves the Default workflow
 * if none is saved, and starts the workflows listening to agents' turns.
 * `container.dispose()` closes the database.
 */
export async function createAppContainer({
  databasePath,
  appVersion,
  worktreeRoot,
  homeDir,
  sentFileRoot,
  scratchRoot,
  folderPicker,
  fileShower,
  windowControls,
  logger,
  agentStarter,
  agentCatalog,
}: AppContainerOptions): Promise<AwilixContainer<Cradle>> {
  const database = await openDatabase({kind: 'sqlite', path: databasePath});
  const container = createContainer<Cradle>({
    injectionMode: InjectionMode.PROXY,
    strict: true,
  });
  // The workflow runner, the named agents' sessions and the board call each
  // other, so they get each other lazily: what they ask for is made the
  // first time they use it, not when they are made.
  const lazily = (name: 'graphRunner' | 'agentSessionService') => ({
    [name]: later(() => container.cradle[name]),
  });
  let runner: GraphRunner | null = null;
  container.register({
    // Shared
    // What agents' ended turns set off is over before the database closes.
    database: asFunction(() => database)
      .singleton()
      .disposer(async db => {
        await runner?.settle();
        await db.close();
      }),
    git: asClass(Git).singleton(),
    locks: asClass(Locks).singleton(),
    boardEvents: asClass(BoardEvents).singleton(),
    workflowEvents: asClass(WorkflowEvents).singleton(),
    projectEvents: asClass(ProjectEvents).singleton(),
    worktreeRoot: asValue(worktreeRoot),
    homeDir: asValue(homeDir),
    sentFileRoot: asValue(sentFileRoot),
    scratchRoot: asValue(scratchRoot),
    logger: asValue(logger),

    // Projects
    projectRepository: asFunction(
      ({database}: Cradle) => database.projects,
    ).singleton(),
    counterRepository: asFunction(
      ({database}: Cradle) => database.counters,
    ).singleton(),
    factRepository: asFunction(
      ({database}: Cradle) => database.facts,
    ).singleton(),
    labelRepository: asFunction(
      ({database}: Cradle) => database.labels,
    ).singleton(),
    projectService: asClass(ProjectService).singleton(),
    factService: asClass(FactService).singleton(),
    labelService: asClass(LabelService).singleton(),

    // Envs and files
    envRepository: asFunction(
      ({database}: Cradle) => database.envs,
    ).singleton(),
    projectFileRepository: asFunction(
      ({database}: Cradle) => database.projectFiles,
    ).singleton(),
    fileVersionRepository: asFunction(
      ({database}: Cradle) => database.fileVersions,
    ).singleton(),
    taskFilesService: asClass(TaskFilesService).singleton(),
    envService: asClass(EnvService).singleton(),
    projectFileService: asClass(ProjectFileService).singleton(),
    sentFileService: asClass(SentFileService).singleton(),
    scratchService: asClass(ScratchService).singleton(),

    // Workflows
    workflowRepository: asFunction(
      ({database}: Cradle) => database.workflows,
    ).singleton(),
    columnRepository: asFunction(
      ({database}: Cradle) => database.columns,
    ).singleton(),
    workflowAgentRepository: asFunction(
      ({database}: Cradle) => database.workflowAgents,
    ).singleton(),
    workflowNodeRepository: asFunction(
      ({database}: Cradle) => database.workflowNodes,
    ).singleton(),
    wireRepository: asFunction(
      ({database}: Cradle) => database.wires,
    ).singleton(),
    workflowService: asClass(WorkflowService).singleton(),

    // Tasks
    taskRepository: asFunction(
      ({database}: Cradle) => database.tasks,
    ).singleton(),
    questionRepository: asFunction(
      ({database}: Cradle) => database.questions,
    ).singleton(),
    codeCommentRepository: asFunction(
      ({database}: Cradle) => database.codeComments,
    ).singleton(),
    milestoneRepository: asFunction(
      ({database}: Cradle) => database.milestones,
    ).singleton(),
    goalRepository: asFunction(
      ({database}: Cradle) => database.goals,
    ).singleton(),
    workItemRepository: asFunction(
      ({database}: Cradle) => database.workItems,
    ).singleton(),
    testCaseRepository: asFunction(
      ({database}: Cradle) => database.testCases,
    ).singleton(),
    worktreeService: asClass(WorktreeService).singleton(),
    taskLinkService: asClass(TaskLinkService).singleton(),
    taskService: asClass(TaskService)
      .singleton()
      .inject(() => lazily('graphRunner')),
    questionService: asClass(QuestionService)
      .singleton()
      .inject(() => lazily('graphRunner')),
    milestoneService: asClass(MilestoneService).singleton(),
    codeCommentService: asClass(CodeCommentService).singleton(),
    goalService: asClass(GoalService).singleton(),
    workItemService: asClass(WorkItemService).singleton(),
    testCaseService: asClass(TestCaseService).singleton(),

    // Boards
    workItemTurns: asClass(WorkItemTurns).singleton(),
    graphRunner: asClass(GraphRunner)
      .singleton()
      .inject(() => lazily('agentSessionService')),
    boardService: asClass(BoardService).singleton(),
    agentSessionService: asClass(AgentSessionService).singleton(),

    // Sessions
    sessionRepository: asFunction(
      ({database}: Cradle) => database.sessions,
    ).singleton(),
    sessionEventRepository: asFunction(
      ({database}: Cradle) => database.sessionEvents,
    ).singleton(),
    // Asked when a session starts, so sessions' services can depend on
    // sessions themselves.
    sessionScopes: asFunction((cradle: Cradle) =>
      sessionScopes(() => cradle),
    ).singleton(),
    agentStarter: asValue(agentStarter),
    agentHost: asClass(AgentHost<LiveSession>)
      .singleton()
      .disposer(host => host.close()),
    sessionService: asClass(SessionService).singleton(),
    runningSessionService: asClass(RunningSessionService).singleton(),

    // Coding agents
    codingAgentRepository: asFunction(
      ({database}: Cradle) => database.codingAgents,
    ).singleton(),
    agentCatalog: asValue(agentCatalog),
    codingAgentService: asClass(CodingAgentService).singleton(),

    // Settings
    appSettingsRepository: asFunction(
      ({database}: Cradle) => database.appSettings,
    ).singleton(),
    folderAccess: asClass(NodeFolderAccess).singleton(),
    appSettingsService: asClass(AppSettingsService).singleton(),

    // Search
    searchRepository: asFunction(
      ({database}: Cradle) => database.search,
    ).singleton(),
    searchService: asClass(SearchService).singleton(),
    appInfo: asValue({version: appVersion, databasePath, homeDir}),

    // The platform's own
    folderPicker: asValue(folderPicker),
    fileShower: asValue(fileShower),
    windowControls: asValue(windowControls),
  });
  await container.cradle.workflowService.seedWorkflows();
  container.cradle.runningSessionService.listen();
  // A turn refused for want of a login signs its coding agent out.
  container.cradle.codingAgentService.watchLogins(
    container.cradle.sessionService,
  );
  runner = container.cradle.graphRunner;
  runner.listen();
  // What was going when the app last closed waits on the person now.
  await runner.recover();
  return container;
}

/**
 * Stands in for a part made later: each use goes to it, made the first time
 * it's used.
 */
function later<T extends object>(get: () => T): T {
  return new Proxy({} as T, {
    get(_, key) {
      const target = get();
      const value = Reflect.get(target, key) as unknown;
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}
