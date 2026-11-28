import {join} from 'node:path';
import type {
  FactRepository,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WorkflowAction,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import type {Shell} from '@tukod/infra-shell';
import type {QuestionService} from '../tasks/question.service';
import type {Locks} from './locks';

export interface ActionServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  factRepository: FactRepository;
  questionService: QuestionService;
  git: Git;
  shell: Shell;
  locks: Locks;
  /** Where worktrees go: one folder per project key inside it. */
  worktreeRoot: string;
}

/** The actions ActionService runs. Prompts are sent by BoardService. */
export type RunnableAction = Exclude<WorkflowAction, {type: 'send_prompt'}>;

/** A check that ran, and how it went. */
export interface CheckRun {
  command: string;
  folder: string;
  exitCode: number | null;
  timedOut: boolean;
  output: string;
}

/** What one action did. A failed one says why. */
export type ActionResult =
  | {ok: true; note: string | null; check?: CheckRun}
  | {ok: false; message: string; check?: CheckRun};

/** The fact that says how a project's tests run. */
export const TEST_COMMAND_FACT = 'command.test';

interface Context {
  project: ProjectRecord;
  task: TaskRecord;
  item: WorkItemRecord;
  /** The task's key, like TUK-12. */
  key: string;
}

/**
 * Runs a workflow's actions for a work item: its worktrees and branches, its
 * commits and merges, its checks, its approval, and its questions. A task's
 * branch is `tukod/TUK-12`, and a work item's `tukod/TUK-12-W3`; their
 * worktrees are outside the repo, in the worktree root. An action never
 * throws: what goes wrong is its result.
 */
export class ActionService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly factRepository: FactRepository;
  private readonly questionService: QuestionService;
  private readonly git: Git;
  private readonly shell: Shell;
  private readonly locks: Locks;
  private readonly worktreeRoot: string;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    factRepository,
    questionService,
    git,
    shell,
    locks,
    worktreeRoot,
  }: ActionServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.factRepository = factRepository;
    this.questionService = questionService;
    this.git = git;
    this.shell = shell;
    this.locks = locks;
    this.worktreeRoot = worktreeRoot;
  }

  /** Runs one action for the work item, as it is saved now. */
  async run(action: RunnableAction, workItemId: string): Promise<ActionResult> {
    try {
      const context = await this.context(workItemId);
      switch (action.type) {
        case 'run_check':
          return await this.runCheck(context, action.command);
        case 'approve':
          return await this.approve(context);
        case 'ask_question':
          return await this.askQuestion(context, action.text);
        default:
          // Git commands on one repo go one at a time, each reading what the
          // one before it saved.
          return await this.locks.run(`git:${context.project.id}`, async () =>
            this.runGit(await this.context(workItemId), action),
          );
      }
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  /** The folder the work item's agent works in. */
  folderOf({
    project,
    task,
    item,
  }: Pick<Context, 'project' | 'task' | 'item'>): string {
    return item.worktreePath ?? task.worktreePath ?? project.path;
  }

  private runGit(
    context: Context,
    action: Extract<
      RunnableAction,
      {type: 'create_worktree' | 'commit' | 'merge' | 'remove_worktree'}
    >,
  ): Promise<ActionResult> {
    switch (action.type) {
      case 'create_worktree':
        return action.scope === 'task'
          ? this.taskWorktree(context)
          : this.itemWorktree(context);
      case 'commit':
        return this.commit(context);
      case 'merge':
        return this.merge(context);
      case 'remove_worktree':
        return this.removeWorktree(context);
    }
  }

  private async taskWorktree(context: Context): Promise<ActionResult> {
    if (context.task.worktreePath !== null) {
      return {ok: true, note: 'The task has its worktree already.'};
    }
    const path = await this.ensureTaskWorktree(context);
    return {ok: true, note: `Made the task's worktree at ${path}.`};
  }

  private async itemWorktree({
    project,
    task,
    item,
    key,
  }: Context): Promise<ActionResult> {
    if (item.worktreePath !== null) {
      return {ok: true, note: 'The work item has its worktree already.'};
    }
    const from = await this.ensureTaskBranch({project, task, key});
    const name = `${key}-W${item.number}`;
    const branch = `tukod/${name}`;
    const path = join(this.worktreeRoot, project.key, name);
    await this.git.createBranch(project.path, branch, from);
    await this.git.addWorktree(project.path, path, branch);
    await this.workItemRepository.updateWorkItem(item.id, {
      branch,
      worktreePath: path,
    });
    return {ok: true, note: `Made the work item's worktree at ${path}.`};
  }

  private async commit(context: Context): Promise<ActionResult> {
    const {task, item, key} = context;
    const folder = item.worktreePath ?? task.worktreePath;
    if (folder === null) {
      return {ok: true, note: 'Nothing to commit: there is no worktree.'};
    }
    const message = `${key}-W${item.number}: ${item.title}`;
    const committed = await this.git.commitAll(folder, message);
    return {ok: true, note: committed ? 'Committed.' : 'Nothing had changed.'};
  }

  /** Merges the work item's branch into its task's branch. */
  private async merge(context: Context): Promise<ActionResult> {
    const {item} = context;
    if (item.branch === null) {
      return {
        ok: true,
        note: 'Nothing to merge: the work item has no branch of its own.',
      };
    }
    const folder = await this.ensureTaskWorktree(context);
    await this.git.merge(folder, item.branch);
    return {ok: true, note: `Merged ${item.branch}.`};
  }

  private async removeWorktree({
    project,
    item,
  }: Context): Promise<ActionResult> {
    if (item.worktreePath === null) {
      return {ok: true, note: 'The work item has no worktree.'};
    }
    await this.git.removeWorktree(project.path, item.worktreePath);
    await this.workItemRepository.updateWorkItem(item.id, {
      worktreePath: null,
    });
    return {ok: true, note: "Removed the work item's worktree."};
  }

  /**
   * Runs the command in the work item's folder; only exit code 0 passes. With
   * no command given, it is the project's test command fact.
   */
  private async runCheck(
    context: Context,
    given: string | null,
  ): Promise<ActionResult> {
    const fact = given?.trim()
      ? null
      : await this.factRepository.getFactByKey(
          context.project.id,
          TEST_COMMAND_FACT,
        );
    const command = given?.trim() || fact?.value.trim();
    if (!command) {
      return {
        ok: false,
        message: `There is no check to run: give the action a command, or set the project's ${TEST_COMMAND_FACT} fact.`,
      };
    }
    const folder = this.folderOf(context);
    const result = await this.shell.run(command, {cwd: folder});
    const check: CheckRun = {command, folder, ...result};
    if (result.exitCode === 0) return {ok: true, note: null, check};
    return {
      ok: false,
      message: result.timedOut
        ? `\`${command}\` took too long, and was stopped.`
        : `\`${command}\` failed, with exit code ${result.exitCode}.`,
      check,
    };
  }

  private async approve({item}: Context): Promise<ActionResult> {
    if (item.approvedAt === null) {
      await this.workItemRepository.updateWorkItem(item.id, {
        approvedAt: new Date(),
      });
    }
    return {ok: true, note: null};
  }

  /** Asks the task's question, and links it to the work item. */
  private async askQuestion(
    {task, item}: Context,
    text: string,
  ): Promise<ActionResult> {
    const question = await this.questionService.askQuestion(task.id, {text});
    await this.workItemRepository.updateWorkItem(item.id, {
      questionIds: [...item.questionIds, question.id],
    });
    return {ok: true, note: `Asked Q${question.number}.`};
  }

  /** The task's branch, made from the project's base branch if it has none. */
  private async ensureTaskBranch({
    project,
    task,
    key,
  }: Pick<Context, 'project' | 'task' | 'key'>): Promise<string> {
    if (task.branch !== null) return task.branch;
    const branch = `tukod/${key}`;
    await this.git.createBranch(project.path, branch, project.baseBranch);
    await this.taskRepository.updateTask(task.id, {branch});
    task.branch = branch;
    return branch;
  }

  /** The task's worktree, on its branch, made if it has none. */
  private async ensureTaskWorktree(context: Context): Promise<string> {
    const {project, task, key} = context;
    if (task.worktreePath !== null) return task.worktreePath;
    const branch = await this.ensureTaskBranch(context);
    const path = join(this.worktreeRoot, project.key, key);
    await this.git.addWorktree(project.path, path, branch);
    await this.taskRepository.updateTask(task.id, {worktreePath: path});
    task.worktreePath = path;
    return path;
  }

  private async context(workItemId: string): Promise<Context> {
    const item = await this.workItemRepository.getWorkItem(workItemId);
    if (item === null) throw new Error('The work item is gone.');
    const task = await this.taskRepository.getTask(item.taskId);
    if (task === null) throw new Error('The task is gone.');
    const project = await this.projectRepository.getProject(task.projectId);
    if (project === null) throw new Error('The project is gone.');
    return {project, task, item, key: `${project.key}-${task.number}`};
  }
}
