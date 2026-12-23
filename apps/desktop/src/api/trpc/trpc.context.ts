import type {
  AgentSessionService,
  AppSettingsService,
  BoardService,
  CodingAgentService,
  EnvLoginService,
  FactService,
  GoalService,
  MilestoneService,
  ProjectEvents,
  ProjectService,
  QuestionService,
  RunningSessionService,
  SessionService,
  TagService,
  TaskService,
  TestCaseService,
  WorkflowEvents,
  WorkflowService,
  WorkItemService,
  WorktreeService,
} from '@tukod/core';

/** Asks the person for a folder. Each platform brings its own, like Electron's dialog. */
export interface FolderPicker {
  /** `null` if they cancel. */
  pickFolder(): Promise<string | null>;
}

/**
 * The app's own window, which draws its own title bar: the window bar's
 * buttons call these.
 */
export interface WindowControls {
  minimize(): void;
  /** Maximises it, or puts it back if it is maximised. */
  toggleMaximize(): void;
  close(): void;
}

/** Shows a file in the system's file manager. Each platform brings its own. */
export interface FileShower {
  /** Opens its folder with the file picked. */
  showInFolder(path: string): void;
}

/** What tukod is, and where it keeps its data. */
export interface AppInfo {
  version: string;
  databasePath: string;
  /** tukod's own folder, where a chat with no project runs. */
  homeDir: string;
}

/** Where the API writes what happened, one line per call. */
export interface Logger {
  info(line: string): void;
  /** A real failure, with the error that caused it. */
  error(line: string, error: unknown): void;
}

/**
 * What every procedure can use, by the same names the services ask for in
 * their constructors. Main passes the container's cradle as this.
 */
export interface ApiContext {
  projectService: ProjectService;
  projectEvents: ProjectEvents;
  envLoginService: EnvLoginService;
  factService: FactService;
  tagService: TagService;
  workflowService: WorkflowService;
  workflowEvents: WorkflowEvents;
  taskService: TaskService;
  questionService: QuestionService;
  milestoneService: MilestoneService;
  goalService: GoalService;
  workItemService: WorkItemService;
  testCaseService: TestCaseService;
  boardService: BoardService;
  sessionService: SessionService;
  worktreeService: WorktreeService;
  agentSessionService: AgentSessionService;
  codingAgentService: CodingAgentService;
  appSettingsService: AppSettingsService;
  runningSessionService: RunningSessionService;
  appInfo: AppInfo;
  folderPicker: FolderPicker;
  fileShower: FileShower;
  windowControls: WindowControls;
  logger: Logger;
}
