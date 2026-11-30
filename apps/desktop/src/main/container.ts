import {
  ActionService,
  AgentHost,
  BoardEvents,
  BoardService,
  FactService,
  GoalService,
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
  type AgentStarter,
  type LiveSession,
  type SessionScopes,
} from '@tukod/core';
import {
  openDatabase,
  type ColumnRepository,
  type CounterRepository,
  type Database,
  type FactRepository,
  type GoalRepository,
  type MilestoneRepository,
  type ProjectRepository,
  type QuestionRepository,
  type SessionEventRepository,
  type SessionRepository,
  type TagRepository,
  type TaskRepository,
  type TestCaseRepository,
  type TransitionRepository,
  type WorkflowRepository,
  type WorkItemRepository,
} from '@tukod/infra-db';
import {Git} from '@tukod/infra-git';
import {Shell} from '@tukod/infra-shell';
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
  FolderPicker,
  Logger,
  WindowControls,
} from '../api/trpc/trpc.context';

/**
 * Everything the app wires together, by the name each part asks for. It holds
 * all of the API's context, so the cradle is what every tRPC call gets.
 */
export interface Cradle extends ApiContext {
  database: Database;
  git: Git;
  shell: Shell;
  locks: Locks;
  boardEvents: BoardEvents;
  worktreeRoot: string;
  projectRepository: ProjectRepository;
  counterRepository: CounterRepository;
  factRepository: FactRepository;
  tagRepository: TagRepository;
  workflowRepository: WorkflowRepository;
  columnRepository: ColumnRepository;
  transitionRepository: TransitionRepository;
  taskRepository: TaskRepository;
  questionRepository: QuestionRepository;
  milestoneRepository: MilestoneRepository;
  goalRepository: GoalRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  actionService: ActionService;
  sessionRepository: SessionRepository;
  sessionEventRepository: SessionEventRepository;
  sessionScopes: SessionScopes;
  agentStarter: AgentStarter;
  agentHost: AgentHost<LiveSession>;
  workItemSessionService: WorkItemSessionService;
}

export interface AppContainerOptions {
  databasePath: string;
  /** Where tasks' worktrees go, outside every repo. */
  worktreeRoot: string;
  /** The platform's own, like Electron's dialog. */
  folderPicker: FolderPicker;
  /** The window's own buttons, like Electron's window. */
  windowControls: WindowControls;
  logger: Logger;
  /** Starts the agent program that sessions run in. */
  agentStarter: AgentStarter;
}

/**
 * Opens the database file, wires the app's parts, saves the Default workflow
 * if none is saved, and moves the work items that were waiting to move when
 * the app last stopped. `container.dispose()` closes the database.
 */
export async function createAppContainer({
  databasePath,
  worktreeRoot,
  folderPicker,
  windowControls,
  logger,
  agentStarter,
}: AppContainerOptions): Promise<AwilixContainer<Cradle>> {
  const database = await openDatabase({kind: 'sqlite', path: databasePath});
  const container = createContainer<Cradle>({
    injectionMode: InjectionMode.PROXY,
    strict: true,
  });
  container.register({
    // Shared
    database: asFunction(() => database)
      .singleton()
      .disposer(db => db.close()),
    git: asClass(Git).singleton(),
    shell: asClass(Shell).singleton(),
    locks: asClass(Locks).singleton(),
    boardEvents: asClass(BoardEvents).singleton(),
    worktreeRoot: asValue(worktreeRoot),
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
    tagRepository: asFunction(
      ({database}: Cradle) => database.tags,
    ).singleton(),
    projectService: asClass(ProjectService).singleton(),
    factService: asClass(FactService).singleton(),
    tagService: asClass(TagService).singleton(),

    // Workflows
    workflowRepository: asFunction(
      ({database}: Cradle) => database.workflows,
    ).singleton(),
    columnRepository: asFunction(
      ({database}: Cradle) => database.columns,
    ).singleton(),
    transitionRepository: asFunction(
      ({database}: Cradle) => database.transitions,
    ).singleton(),
    workflowService: asClass(WorkflowService).singleton(),

    // Tasks
    taskRepository: asFunction(
      ({database}: Cradle) => database.tasks,
    ).singleton(),
    questionRepository: asFunction(
      ({database}: Cradle) => database.questions,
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
    taskService: asClass(TaskService).singleton(),
    questionService: asClass(QuestionService).singleton(),
    milestoneService: asClass(MilestoneService).singleton(),
    goalService: asClass(GoalService).singleton(),
    workItemService: asClass(WorkItemService).singleton(),
    testCaseService: asClass(TestCaseService).singleton(),

    // Boards
    actionService: asClass(ActionService).singleton(),
    boardService: asClass(BoardService).singleton(),
    workItemSessionService: asClass(WorkItemSessionService).singleton(),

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

    // The platform's own
    folderPicker: asValue(folderPicker),
    windowControls: asValue(windowControls),
  });
  await container.cradle.workflowService.seedDefaultWorkflow();
  await container.cradle.boardService.resumePendingMoves();
  return container;
}
