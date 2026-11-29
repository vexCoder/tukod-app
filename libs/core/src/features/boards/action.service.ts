import {join} from 'node:path';
import type {
  CounterRepository,
  ProjectRecord,
  ProjectRepository,
  QuestionRepository,
  TaskRecord,
  TaskRepository,
  TestCaseRepository,
  WorkflowAction,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import type {Shell} from '@tukod/infra-shell';
import type {Locks} from './locks';

export interface ActionServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  questionRepository: QuestionRepository;
  counterRepository: CounterRepository;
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

/** The actions that are gates: they say yes or no, and change nothing. */
export const GATES: ReadonlySet<WorkflowAction['type']> = new Set([
  'run_check',
  'no_uncommitted_changes',
  'has_branch',
  'has_worktree',
  'test_cases_passed',
  'questions_answered',
]);

/** The fill-ins text in an action can use, besides `{counter}`. */
export const FILL_INS = [
  'project.key',
  'project.base',
  'task.key',
  'task.type',
  'task.title',
  'task.slug',
  'item.number',
  'item.title',
  'item.slug',
  'item.branch',
] as const;

export type FillIn = (typeof FILL_INS)[number];

/** How many uncommitted files a failed gate lists before it stops. */
const MOST_LISTED = 20;

interface Context {
  project: ProjectRecord;
  task: TaskRecord;
  item: WorkItemRecord;
  /** The task's key, like TUK-12. */
  key: string;
}

/**
 * Runs a workflow's actions for the work item moving. Each does its one job,
 * the way git or the app does it, and fails with the reason when it can't:
 * whether they make sense where they are is the workflow's business. A work
 * item works in its worktree, or in the project's own folder while it has
 * none. An action never throws: what goes wrong is its result.
 */
export class ActionService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly counterRepository: CounterRepository;
  private readonly git: Git;
  private readonly shell: Shell;
  private readonly locks: Locks;
  private readonly worktreeRoot: string;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    testCaseRepository,
    questionRepository,
    counterRepository,
    git,
    shell,
    locks,
    worktreeRoot,
  }: ActionServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.questionRepository = questionRepository;
    this.counterRepository = counterRepository;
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
        case 'has_branch':
          return hasBranch(context);
        case 'has_worktree':
          return hasWorktree(context);
        case 'test_cases_passed':
          return await this.testCasesPassed(context);
        case 'questions_answered':
          return await this.questionsAnswered(context);
        case 'approve':
          return await this.approve(context);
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

  /**
   * The text with its fill-ins filled for the work item, like
   * `tukod/{task.key}-W{item.number}` to `tukod/TUK-12-W3`. `{counter}` takes
   * the project's next number, once however often the text uses it. Throws
   * for a fill-in it doesn't know, or one the work item has no value for.
   */
  async fillIn(text: string, workItemId: string): Promise<string> {
    return this.fill(text, await this.context(workItemId));
  }

  private runGit(
    context: Context,
    action: Extract<
      RunnableAction,
      {
        type:
          | 'create_branch'
          | 'create_worktree'
          | 'merge'
          | 'remove_worktree'
          | 'remove_branch'
          | 'no_uncommitted_changes';
      }
    >,
  ): Promise<ActionResult> {
    switch (action.type) {
      case 'create_branch':
        return this.createBranch(context, action);
      case 'create_worktree':
        return this.createWorktree(context, action);
      case 'merge':
        return this.merge(context, action.into);
      case 'remove_worktree':
        return this.removeWorktree(context);
      case 'remove_branch':
        return this.removeBranch(context, action.name);
      case 'no_uncommitted_changes':
        return this.noUncommittedChanges(context);
    }
  }

  /** Makes the branch, and switches the work item's folder onto it. */
  private async createBranch(
    context: Context,
    {name, from}: {name: string; from: string},
  ): Promise<ActionResult> {
    const branch = await this.fill(name, context);
    const start = await this.fill(from, context);
    const folder = folderOf(context);
    await this.git.checkoutNewBranch(folder, branch, start);
    await this.workItemRepository.updateWorkItem(context.item.id, {branch});
    return {ok: true, note: `Made ${branch} from ${start} in ${folder}.`};
  }

  /** Makes the branch in a new worktree, and moves the work item there. */
  private async createWorktree(
    context: Context,
    {name, from}: {name: string; from: string},
  ): Promise<ActionResult> {
    const branch = await this.fill(name, context);
    const start = await this.fill(from, context);
    const {project, item} = context;
    const path = join(this.worktreeRoot, project.key, folderName(branch));
    await this.git.addWorktree(project.path, path, branch, start);
    await this.workItemRepository.updateWorkItem(item.id, {
      branch,
      worktreePath: path,
    });
    return {ok: true, note: `Made ${branch} from ${start} at ${path}.`};
  }

  /** Merges the work item's branch into `into`, where that is checked out. */
  private async merge(context: Context, into: string): Promise<ActionResult> {
    const target = await this.fill(into, context);
    const {project, item} = context;
    if (item.branch === null) {
      return {ok: false, message: `W${item.number} has no branch.`};
    }
    const folder = await this.git.findCheckout(project.path, target);
    if (folder === null) {
      return {
        ok: false,
        message: `${target} isn't checked out anywhere, so there is nowhere to merge into it.`,
      };
    }
    await this.git.merge(folder, item.branch);
    return {ok: true, note: `Merged ${item.branch} into ${target}.`};
  }

  /** Removes the work item's worktree, changes and all. Its branch stays. */
  private async removeWorktree({
    project,
    item,
  }: Context): Promise<ActionResult> {
    if (item.worktreePath === null) {
      return {ok: false, message: `W${item.number} has no worktree.`};
    }
    await this.git.removeWorktree(project.path, item.worktreePath);
    await this.workItemRepository.updateWorkItem(item.id, {
      worktreePath: null,
    });
    return {ok: true, note: `Removed ${item.worktreePath}.`};
  }

  /** Deletes the branch, as far as git lets it. */
  private async removeBranch(
    context: Context,
    name: string,
  ): Promise<ActionResult> {
    const branch = await this.fill(name, context);
    await this.git.deleteBranch(context.project.path, branch);
    if (context.item.branch === branch) {
      await this.workItemRepository.updateWorkItem(context.item.id, {
        branch: null,
      });
    }
    return {ok: true, note: `Deleted ${branch}.`};
  }

  /** Runs the command in the work item's folder; only exit code 0 passes. */
  private async runCheck(
    context: Context,
    command: string | null,
  ): Promise<ActionResult> {
    if (!command?.trim()) return {ok: true, note: 'No command, so none ran.'};
    const filled = await this.fill(command.trim(), context);
    const folder = folderOf(context);
    const result = await this.shell.run(filled, {cwd: folder});
    const check: CheckRun = {command: filled, folder, ...result};
    if (result.exitCode === 0) return {ok: true, note: null, check};
    return {
      ok: false,
      message: result.timedOut
        ? `\`${filled}\` took too long, and was stopped.`
        : `\`${filled}\` failed, with exit code ${result.exitCode}.`,
      check,
    };
  }

  private async noUncommittedChanges(context: Context): Promise<ActionResult> {
    const changes = await this.git.uncommittedChanges(folderOf(context));
    if (changes.length === 0) return {ok: true, note: null};
    const listed = changes.slice(0, MOST_LISTED);
    const more = changes.length - listed.length;
    return {
      ok: false,
      message: [
        `W${context.item.number} has uncommitted changes:`,
        ...listed,
        ...(more > 0 ? [`and ${more} more`] : []),
      ].join('\n'),
    };
  }

  private async testCasesPassed({item}: Context): Promise<ActionResult> {
    const cases = await this.testCaseRepository.listTestCasesByWorkItem(
      item.id,
    );
    const open = cases.filter(c => c.status !== 'passed');
    if (open.length === 0) return {ok: true, note: null};
    return {
      ok: false,
      message: `Not passed yet: ${open.map(c => `T${c.number} (${c.status})`).join(', ')}.`,
    };
  }

  private async questionsAnswered({item}: Context): Promise<ActionResult> {
    const open: number[] = [];
    for (const id of item.questionIds) {
      const question = await this.questionRepository.getQuestion(id);
      if (question !== null && question.answeredAt === null) {
        open.push(question.number);
      }
    }
    if (open.length === 0) return {ok: true, note: null};
    open.sort((a, b) => a - b);
    return {
      ok: false,
      message: `Not answered yet: ${open.map(n => `Q${n}`).join(', ')}.`,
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

  private async fill(text: string, context: Context): Promise<string> {
    const {project, task, item, key} = context;
    const values: Record<FillIn, string | null> = {
      'project.key': project.key,
      'project.base': project.baseBranch,
      'task.key': key,
      'task.type': task.type,
      'task.title': task.title,
      'task.slug': slug(task.title),
      'item.number': String(item.number),
      'item.title': item.title,
      'item.slug': slug(item.title),
      'item.branch': item.branch,
    };
    const counter = text.includes('{counter}')
      ? String(await this.counterRepository.nextCounter(project.id)).padStart(
          4,
          '0',
        )
      : null;
    return fillTemplate(text, {...values, counter}, item.number);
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

/**
 * The text with each `{name}` in it replaced by its value. Throws for a name
 * with no value: one it doesn't know, or one the work item hasn't got.
 */
export function fillTemplate(
  text: string,
  values: Record<string, string | null>,
  itemNumber: number,
): string {
  return text.replace(/\{([^{}]*)\}/g, (_, name: string) => {
    if (!Object.hasOwn(values, name)) {
      throw new Error(`{${name}} isn't a fill-in.`);
    }
    const value = values[name];
    if (value === null || value === undefined) {
      throw new Error(`W${itemNumber} has no ${name.replace('item.', '')}.`);
    }
    return value;
  });
}

/** Text as it goes in a branch name: lower case, words joined by hyphens. */
export function slug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** The folder a work item works in: its worktree, or else the project's. */
function folderOf({project, item}: Context): string {
  return item.worktreePath ?? project.path;
}

/** A branch name as a folder name: what can't be in one becomes a hyphen. */
function folderName(branch: string): string {
  return branch.replace(/[\\/:*?"<>|\s]+/g, '-');
}

function hasBranch({item}: Context): ActionResult {
  return item.branch === null
    ? {ok: false, message: `W${item.number} has no branch.`}
    : {ok: true, note: null};
}

function hasWorktree({item}: Context): ActionResult {
  return item.worktreePath === null
    ? {ok: false, message: `W${item.number} has no worktree.`}
    : {ok: true, note: null};
}
