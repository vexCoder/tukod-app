import {basename, resolve} from 'node:path';
import type {
  PermissionDecision,
  PermissionRequest,
  SessionOptions,
  ToolKind,
} from '@tukod/infra-agent';
import type {
  FactRecord,
  ProjectRecord,
  ProjectRepository,
  TagRecord,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {boardTools} from '../boards/board.tools';
import {taskTools, type TaskToolServices} from '../tasks/task.tools';
import type {FactService} from './fact.service';
import {
  AlreadyAGitRepoError,
  BlankProjectNameError,
  InvalidProjectKeyError,
  NotAGitRepoError,
  ProjectAlreadyAddedError,
  ProjectKeyTakenError,
  ProjectNotFoundError,
  UnknownBaseBranchError,
} from './project.errors';
import {projectTools} from './project.tools';
import type {TagService} from './tag.service';

export interface ProjectServiceDeps extends Omit<
  TaskToolServices,
  'tagService'
> {
  projectRepository: ProjectRepository;
  git: Git;
  factService: FactService;
  tagService: TagService;
}

/** A folder's repo, as seen before it's added. */
export interface RepoInfo {
  /** The repo's top folder. */
  root: string;
  branches: string[];
}

export interface ProjectInput {
  folder: string;
  /** The branch tickets start from, like `dev`. */
  /** Where tasks start without a word from the agent; the repo's branch when left out. */
  baseBranch?: string;
  /** Defaults to the repo's folder name. */
  name?: string;
  /** Short and unique, like TUK. Defaults to letters from the name. */
  key?: string;
  /** Other folders its agents may work in, in order. None unless given. */
  folders?: string[];
}

/** What can change about a project once it is added. */
export interface ProjectEdit {
  name?: string;
  /** Other folders its agents may work in, in order, replacing the old. */
  folders?: string[];
}

/** A capital letter, then capital letters or digits: ten at most. */
const KEY = /^[A-Z][A-Z0-9]{0,9}$/;

/** Adds, creates and keeps the list of projects. A project is one git repo. */
export class ProjectService {
  private readonly projectRepository: ProjectRepository;
  private readonly git: Git;
  private readonly factService: FactService;
  private readonly tagService: TagService;
  /** What the session's task tools work through. */
  private readonly taskToolServices: TaskToolServices;

  constructor({
    projectRepository,
    git,
    factService,
    tagService,
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    boardService,
  }: ProjectServiceDeps) {
    this.projectRepository = projectRepository;
    this.git = git;
    this.factService = factService;
    this.tagService = tagService;
    this.taskToolServices = {
      taskService,
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      testCaseService,
      boardService,
      tagService,
    };
  }

  /** Looks at the repo `folder` is in: its top folder and its branches. */
  async inspectFolder(folder: string): Promise<RepoInfo> {
    const root = await this.git.getRepoRoot(folder);
    if (root === null) {
      throw new NotAGitRepoError(folder);
    }
    return {root, branches: await this.git.listBranches(root)};
  }

  /** Adds an existing repo. A folder inside it adds the whole repo. */
  async addProject({
    folder,
    baseBranch: given,
    name,
    key,
    folders = [],
  }: ProjectInput): Promise<ProjectRecord> {
    const {root, branches} = await this.inspectFolder(folder);
    // Tasks start where the agent says; without a word, from the branch the
    // repo is on when it is added.
    const baseBranch =
      given ?? (await this.git.currentBranch(root)) ?? branches[0] ?? 'main';
    if (given !== undefined && !branches.includes(given)) {
      throw new UnknownBaseBranchError(root, given);
    }
    const checkedName = projectName(name ?? basename(root));
    if ((await this.projectRepository.getProjectByPath(root)) !== null) {
      throw new ProjectAlreadyAddedError(root);
    }
    return this.projectRepository.createProject({
      name: checkedName,
      key: await this.projectKey(key, checkedName),
      path: root,
      folders: otherFolders(folders, root),
      baseBranch,
    });
  }

  /**
   * Makes `folder` a new repo, creating it if it's missing: on `baseBranch`,
   * or on git's own default branch.
   */
  async createProject({
    folder,
    baseBranch: given,
    name,
    key,
    folders = [],
  }: ProjectInput): Promise<ProjectRecord> {
    const path = resolve(folder);
    const checkedName = projectName(name ?? basename(path));
    // The key is settled before the repo is made, so a refusal leaves no repo.
    const checkedKey = await this.projectKey(key, checkedName);
    if ((await this.git.getRepoRoot(path)) !== null) {
      throw new AlreadyAGitRepoError(path);
    }
    const root = await this.git.createRepo(path, given);
    if ((await this.projectRepository.getProjectByPath(root)) !== null) {
      throw new ProjectAlreadyAddedError(root);
    }
    const baseBranch = given ?? (await this.git.currentBranch(root)) ?? 'main';
    return this.projectRepository.createProject({
      name: checkedName,
      key: checkedKey,
      path: root,
      folders: otherFolders(folders, root),
      baseBranch,
    });
  }

  /** By name, ignoring case. */
  listProjects(): Promise<ProjectRecord[]> {
    return this.projectRepository.listProjects();
  }

  getProject(id: string): Promise<ProjectRecord | null> {
    return this.projectRepository.getProject(id);
  }

  /**
   * Changes what is given. A name can't be made blank. Folders given replace
   * the ones it had, cleaned like a new project's.
   */
  async updateProject(id: string, edit: ProjectEdit): Promise<void> {
    const name = edit.name === undefined ? undefined : projectName(edit.name);
    const project = await this.projectRepository.getProject(id);
    if (project === null) throw new ProjectNotFoundError(id);
    await this.projectRepository.updateProject(id, {
      ...(name !== undefined && {name}),
      ...(edit.folders !== undefined && {
        folders: otherFolders(edit.folders, project.path),
      }),
    });
  }

  /**
   * Forgets the project, once each of its tasks is removed the way removing
   * a task does it: its agents stopped, and its worktree removed. Its folder,
   * repo and branches are left as they are. If a task can't be removed, the
   * project stays, with the tasks not removed yet.
   */
  async removeProject(id: string): Promise<void> {
    if ((await this.projectRepository.getProject(id)) === null) {
      throw new ProjectNotFoundError(id);
    }
    const {taskService} = this.taskToolServices;
    for (const task of await taskService.listTasks(id)) {
      await taskService.removeTask(task.id);
    }
    await this.projectRepository.deleteProject(id);
  }

  /**
   * The project's details as text for an agent: its rules first, then its
   * other facts by section, and its tags.
   */
  async describeProject(projectId: string): Promise<string> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    return detailsText({
      project,
      facts: await this.factService.listFacts(projectId),
      tags: await this.tagService.listTags(projectId),
    });
  }

  /**
   * How the project's chats start: in the project's folder, told its
   * details, reading and running single git commands only, and keeping the
   * details and tasks with its tools.
   */
  async sessionOptions(
    projectId: string,
    /** The chat starting, which asks the questions and hears their answers. */
    sessionId: string | null = null,
  ): Promise<SessionOptions> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    return {
      cwd: project.path,
      additionalDirectories: project.folders,
      systemPrompt: {
        mode: 'append',
        text: [
          `You are the project assistant in tukod for "${project.name}".`,
          "You can read the project's code, but you can't change it: edits are refused, and so are commands other than git.",
          'You can run git commands, one at a time: a single git command, with no chaining, pipes, redirects or substitutions. When the person asks, make branches and merge them the way they say.',
          "Keep the project's details current with your tukod tools: its facts (summary, language, commands, folders, rules and so on) and its tags.",
          "Plan the project's work as tasks with your tukod tools. A task is a dev plan: its goal and scope, questions for the person to answer, milestones, goals, and work items done in order, each with its test cases.",
          'Each task has a board its work items move along; get_board shows it. When the person says to start work items, start them with start_work_items: each gets its own agent, and they work at the same time.',
          'When the person asks, move work items along the board with move_work_item, and add their comments to work items with comment_on_work_item.',
          "Each task has its own worktree, a copy of the repo its work items' agents work in; get_task shows where. Once a task's work is merged, call task_merged to remove it.",
          'Below are the details as they were when this session started. Call get_project_details to see them as they are now.',
          '',
          await this.describeProject(projectId),
        ].join('\n'),
      },
      tools: [
        ...projectTools(
          {
            projectService: this,
            factService: this.factService,
            tagService: this.tagService,
          },
          projectId,
        ),
        ...taskTools(this.taskToolServices, projectId, sessionId),
        ...boardTools(this.taskToolServices, projectId),
      ],
      canUseTool: readOnlyOrGit,
    };
  }

  /**
   * The key given, checked and free; or, with none given, letters from the
   * name with a number after them if another project has those.
   */
  private async projectKey(
    key: string | undefined,
    name: string,
  ): Promise<string> {
    if (key !== undefined) {
      const given = key.trim();
      if (!KEY.test(given)) throw new InvalidProjectKeyError(given);
      if ((await this.projectRepository.getProjectByKey(given)) !== null) {
        throw new ProjectKeyTakenError(given);
      }
      return given;
    }
    const base = keyFrom(name);
    for (let n = 1; ; n += 1) {
      const candidate = n === 1 ? base : `${base}${n}`;
      if ((await this.projectRepository.getProjectByKey(candidate)) === null) {
        return candidate;
      }
    }
  }
}

/**
 * The first three letters or digits of the name, in capitals, starting with
 * a letter: tukod is TUK. A name with no letters gets P.
 */
function keyFrom(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const start = letters.replace(/^[0-9]+/, '');
  return start.slice(0, 3) || 'P';
}

/**
 * A project's other folders as they are kept: each a full path, in order,
 * with blanks, repeats and the project's own folder left out.
 */
function otherFolders(folders: string[], path: string): string[] {
  const own = resolve(path);
  const kept: string[] = [];
  for (const folder of folders) {
    if (folder.trim() === '') continue;
    const full = resolve(folder.trim());
    if (full === own || kept.includes(full)) continue;
    kept.push(full);
  }
  return kept;
}

/** A project's name, trimmed. A blank name is refused. */
function projectName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') {
    throw new BlankProjectNameError();
  }
  return trimmed;
}

/** What reading needs, and nothing that changes the repo or the machine. */
const READING: ReadonlySet<ToolKind> = new Set([
  'read',
  'search',
  'think',
  'fetch',
]);

/**
 * Lets the agent read, and refuses edits, deletes, moves, commands and
 * anything else. The project's own tools are allowed before this is asked.
 */
export function readOnly({toolCall}: PermissionRequest): PermissionDecision {
  return READING.has(toolCall.kind) ? 'allow' : 'reject';
}

/**
 * What chains, pipes or redirects commands, or runs one inside another: on
 * Windows' shell and on POSIX ones.
 */
const NOT_ONE_COMMAND = /[;&|<>`\r\n]|\$\(/;

/**
 * Lets the agent read, and run one git command at a time: nothing chained,
 * piped, redirected or substituted. Everything else is refused.
 */
export function readOnlyOrGit(request: PermissionRequest): PermissionDecision {
  const {kind, command} = request.toolCall;
  if (kind === 'execute' && command !== null) {
    const line = command.trim();
    return /^git(\s|$)/.test(line) && !NOT_ONE_COMMAND.test(line)
      ? 'allow'
      : 'reject';
  }
  return readOnly(request);
}

/** Which section a fact is in: its key, up to the first dot. */
const sectionOf = (key: string) => key.split('.')[0] ?? key;

/**
 * The project's details as text for an agent: the rules every agent must
 * follow first, then the other facts by section, then the tags. Facts keep
 * their order.
 */
function detailsText({
  project,
  facts,
  tags,
}: {
  project: ProjectRecord;
  facts: FactRecord[];
  tags: TagRecord[];
}): string {
  const tagName = new Map(tags.map(tag => [tag.id, tag.name]));
  const tagged = (fact: FactRecord) => {
    const names = fact.tagIds.flatMap(id => tagName.get(id) ?? []);
    return names.length > 0 ? ` [${names.join(', ')}]` : '';
  };
  const lines = [
    `# Project: ${project.name}`,
    `Folder: ${project.path}`,
    ...(project.folders.length > 0
      ? [`Other folders: ${project.folders.join(', ')}`]
      : []),
    `Tasks start from the branch the project's rules name, given to create_task; without one, from ${project.baseBranch}.`,
  ];

  const rules = facts.filter(fact => sectionOf(fact.key) === 'rule');
  lines.push('', '## Rules');
  if (rules.length === 0) lines.push('None yet.');
  else lines.push('Every agent working on this project must follow these.');
  // A rule's label is its short name; its value says it in full, then why.
  for (const rule of rules) {
    const said = rule.value ? `: ${rule.value}` : '';
    lines.push(`- ${rule.label}${said}${tagged(rule)} (key: ${rule.key})`);
  }

  const sections = new Map<string, string[]>();
  for (const fact of facts) {
    const section = sectionOf(fact.key);
    if (section === 'rule') continue;
    const line = `- ${fact.label}: ${fact.value}${tagged(fact)} (key: ${fact.key})`;
    sections.set(section, [...(sections.get(section) ?? []), line]);
  }
  lines.push('', '## Facts');
  if (sections.size === 0) lines.push('None yet.');
  for (const [section, sectionLines] of sections) {
    lines.push(`### ${section}`, ...sectionLines);
  }

  lines.push('', '## Tags');
  lines.push(
    tags.length === 0 ? 'None yet.' : tags.map(t => t.name).join(', '),
  );
  return lines.join('\n');
}
