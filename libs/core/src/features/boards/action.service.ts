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
import type {Shell} from '@tukod/infra-shell';

export interface ActionServiceDeps {
  projectRepository: ProjectRepository;
  taskRepository: TaskRepository;
  workItemRepository: WorkItemRepository;
  testCaseRepository: TestCaseRepository;
  questionRepository: QuestionRepository;
  counterRepository: CounterRepository;
  shell: Shell;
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
] as const;

export type FillIn = (typeof FILL_INS)[number];

interface Context {
  project: ProjectRecord;
  task: TaskRecord;
  item: WorkItemRecord;
  /** The task's key, like TUK-12. */
  key: string;
}

/**
 * Runs a workflow's actions for the work item moving. Each does its one job,
 * and fails with the reason when it can't: whether they make sense where they
 * are is the workflow's business. Checks run in the task's worktree. An
 * action never throws: what goes wrong is its result.
 */
export class ActionService {
  private readonly projectRepository: ProjectRepository;
  private readonly taskRepository: TaskRepository;
  private readonly workItemRepository: WorkItemRepository;
  private readonly testCaseRepository: TestCaseRepository;
  private readonly questionRepository: QuestionRepository;
  private readonly counterRepository: CounterRepository;
  private readonly shell: Shell;

  constructor({
    projectRepository,
    taskRepository,
    workItemRepository,
    testCaseRepository,
    questionRepository,
    counterRepository,
    shell,
  }: ActionServiceDeps) {
    this.projectRepository = projectRepository;
    this.taskRepository = taskRepository;
    this.workItemRepository = workItemRepository;
    this.testCaseRepository = testCaseRepository;
    this.questionRepository = questionRepository;
    this.counterRepository = counterRepository;
    this.shell = shell;
  }

  /** Runs one action for the work item, as it is saved now. */
  async run(action: RunnableAction, workItemId: string): Promise<ActionResult> {
    try {
      const context = await this.context(workItemId);
      switch (action.type) {
        case 'run_check':
          return await this.runCheck(context, action.command);
        case 'test_cases_passed':
          return await this.testCasesPassed(context);
        case 'questions_answered':
          return await this.questionsAnswered(context);
        case 'approve':
          return await this.approve(context);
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
   * `{task.key}-W{item.number}` to `TUK-12-W3`. `{counter}` takes
   * the project's next number, once however often the text uses it. Throws
   * for a fill-in it doesn't know, or one the work item has no value for.
   */
  async fillIn(text: string, workItemId: string): Promise<string> {
    return this.fill(text, await this.context(workItemId));
  }

  /** Runs the command in the task's worktree; only exit code 0 passes. */
  private async runCheck(
    context: Context,
    command: string | null,
  ): Promise<ActionResult> {
    if (!command?.trim()) return {ok: true, note: 'No command, so none ran.'};
    const folder = context.task.worktreePath;
    if (folder === null) {
      return {
        ok: false,
        message: `${context.key} has no worktree to run \`${command.trim()}\` in: it was removed once the task was merged.`,
      };
    }
    const filled = await this.fill(command.trim(), context);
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
    const values: Record<FillIn, string> = {
      'project.key': project.key,
      'project.base': project.baseBranch,
      'task.key': key,
      'task.type': task.type,
      'task.title': task.title,
      'task.slug': slug(task.title),
      'item.number': String(item.number),
      'item.title': item.title,
      'item.slug': slug(item.title),
    };
    if (!text.includes('{counter}')) return fillTemplate(text, values);
    const counter = await this.counterRepository.nextCounter(project.id);
    return fillTemplate(text, {
      ...values,
      counter: String(counter).padStart(4, '0'),
    });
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
 * it has no value for.
 */
export function fillTemplate(
  text: string,
  values: Record<string, string>,
): string {
  return text.replace(/\{([^{}]*)\}/g, (_, name: string) => {
    const value = Object.hasOwn(values, name) ? values[name] : undefined;
    if (value === undefined) throw new Error(`{${name}} isn't a fill-in.`);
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
