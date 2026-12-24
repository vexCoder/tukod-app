import {basename, resolve} from 'node:path';
import type {SessionOptions} from '@tukod/infra-agent';
import type {
  FactRecord,
  ProjectRecord,
  ProjectRepository,
  LabelRecord,
} from '@tukod/infra-db';
import type {Git} from '@tukod/infra-git';
import {boardTools} from '../boards/board.tools';
import {chatInstructions, homeChatInstructions} from '../prompts/built-in';
import type {SessionService} from '../sessions/session.service';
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
import type {BoardEvents} from '../boards/board-events';
import type {WorkflowEvents} from '../workflows/workflow-events';
import {workflowTools} from '../workflows/workflow.tools';
import type {ProjectEvents} from './project-events';
import {projectTools} from './project.tools';
import type {EnvService} from '../files/env.service';
import type {ProjectFileService} from '../files/project-file.service';
import {projectFilesTools} from '../files/project-files.tools';
import type {LabelService} from './label.service';

export interface ProjectServiceDeps extends Omit<
  TaskToolServices,
  'labelService'
> {
  projectRepository: ProjectRepository;
  git: Git;
  factService: FactService;
  labelService: LabelService;
  envService: EnvService;
  projectFileService: ProjectFileService;
  sessionService: SessionService;
  workflowEvents: WorkflowEvents;
  projectEvents: ProjectEvents;
  boardEvents: BoardEvents;
  /** tukod's own folder, where a chat with no project runs. */
  homeDir: string;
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
  private readonly labelService: LabelService;
  private readonly envService: EnvService;
  private readonly projectFileService: ProjectFileService;
  private readonly sessionService: SessionService;
  /** What the session's task tools work through. */
  private readonly taskToolServices: TaskToolServices;
  private readonly workflowEvents: WorkflowEvents;
  private readonly projectEvents: ProjectEvents;
  private readonly boardEvents: BoardEvents;
  private readonly homeDir: string;

  constructor({
    projectRepository,
    git,
    factService,
    labelService,
    taskLinkService,
    codeCommentService,
    envService,
    projectFileService,
    taskService,
    questionService,
    milestoneService,
    goalService,
    workItemService,
    workflowService,
    testCaseService,
    boardService,
    taskFilesService,
    sessionService,
    workflowEvents,
    projectEvents,
    boardEvents,
    homeDir,
  }: ProjectServiceDeps) {
    this.homeDir = homeDir;
    this.workflowEvents = workflowEvents;
    this.projectEvents = projectEvents;
    this.boardEvents = boardEvents;
    this.projectRepository = projectRepository;
    this.sessionService = sessionService;
    this.git = git;
    this.factService = factService;
    this.labelService = labelService;
    this.envService = envService;
    this.projectFileService = projectFileService;
    this.taskToolServices = {
      taskService,
      questionService,
      milestoneService,
      goalService,
      workItemService,
      workflowService,
      testCaseService,
      boardService,
      taskFilesService,
      labelService,
      taskLinkService,
      codeCommentService,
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
      workflowId: await this.firstWorkflow(),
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
      workflowId: await this.firstWorkflow(),
    });
  }

  /** The workflow a new project runs on: the first. `null` if there is none. */
  private async firstWorkflow(): Promise<string | null> {
    const {workflowService} = this.taskToolServices;
    return (await workflowService.workflowForNewProject())?.id ?? null;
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
   * Forgets the project: its chats are stopped and removed, then each of
   * its tasks is deleted the way deleting a task does it, its agents
   * stopped and its folders deleted. Its folder, repo and branches are left
   * as they are. If a task can't be deleted, the project stays, with the
   * tasks not deleted yet.
   */
  async removeProject(id: string): Promise<void> {
    if ((await this.projectRepository.getProject(id)) === null) {
      throw new ProjectNotFoundError(id);
    }
    for (const chat of await this.sessionService.listProjectSessions(id)) {
      await this.sessionService.removeProjectSession(chat.id);
    }
    const {taskService} = this.taskToolServices;
    for (const task of await taskService.listTasks(id)) {
      await taskService.deleteTask(task.id);
    }
    await this.projectRepository.deleteProject(id);
  }

  /**
   * The project's details as text for an agent: its rules first, then its
   * other facts by section, and its labels.
   */
  async describeProject(projectId: string): Promise<string> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    return detailsText({
      project,
      facts: await this.factService.listFacts(projectId),
      labels: await this.labelService.listLabels(projectId),
    });
  }

  /**
   * The project's details and its rules as text apart, for the `{project}`
   * and `{rules}` blocks of an agent's instructions.
   */
  async describeProjectParts(projectId: string): Promise<{
    project: string;
    rules: string;
    /** Each rule on a line of its own, by its key. */
    eachRule: Record<string, string>;
  }> {
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    const facts = await this.factService.listFacts(projectId);
    const parts = detailsParts({
      project,
      facts,
      labels: await this.labelService.listLabels(projectId),
    });
    return {
      project: [...parts.header, '', ...parts.facts].join('\n'),
      rules: [`# Rules of ${project.name}`, ...parts.rules].join('\n'),
      eachRule: Object.fromEntries(
        facts
          .filter(({key}) => sectionOf(key) === 'rule')
          .map(({key, label, value}) => [
            key,
            `The rule ${label}${value ? `: ${value}` : ''}`,
          ]),
      ),
    };
  }

  /**
   * How the project's chats start: in the project's folder, told what tukod
   * tells every chat and the project's details, with the tools to keep the
   * details and plan and run tasks. A chat with no project, `null`, starts
   * in tukod's own folder with only the workflow tools. It runs in whatever
   * mode the person picks; tukod answers nothing for them.
   */
  async sessionOptions(
    projectId: string | null,
    /** The chat starting, which asks the questions and hears their answers. */
    sessionId: string | null = null,
  ): Promise<SessionOptions> {
    if (projectId === null) {
      return {
        cwd: this.homeDir,
        systemPrompt: {mode: 'append', text: homeChatInstructions()},
        tools: this.workflowTools(),
      };
    }
    const project = await this.projectRepository.getProject(projectId);
    if (project === null) throw new ProjectNotFoundError(projectId);
    return {
      cwd: project.path,
      additionalDirectories: project.folders,
      systemPrompt: {
        mode: 'append',
        text: [
          chatInstructions(project.name),
          '',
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
            labelService: this.labelService,
            projectEvents: this.projectEvents,
          },
          projectId,
        ),
        ...projectFilesTools(
          {
            envService: this.envService,
            projectFileService: this.projectFileService,
            taskFilesService: this.taskToolServices.taskFilesService,
            projectEvents: this.projectEvents,
          },
          projectId,
        ),
        ...taskTools(this.taskToolServices, projectId, sessionId),
        ...boardTools(this.taskToolServices, projectId),
        ...this.workflowTools(),
      ],
    };
  }

  /** The tools a chat shapes the saved workflows with. */
  private workflowTools() {
    return workflowTools({
      workflowService: this.taskToolServices.workflowService,
      workflowEvents: this.workflowEvents,
    });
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

/** Which section a fact is in: its key, up to the first dot. */
const sectionOf = (key: string) => key.split('.')[0] ?? key;

/**
 * The project's details as text for an agent: the rules every agent must
 * follow first, then the other facts by section, then the labels. Facts keep
 * their order.
 */
function detailsText(details: {
  project: ProjectRecord;
  facts: FactRecord[];
  labels: LabelRecord[];
}): string {
  const {header, rules, facts} = detailsParts(details);
  return [...header, '', '## Rules', ...rules, '', ...facts].join('\n');
}

/**
 * The project's details in parts: its name and folders, its rules, and its
 * other facts by section with its labels.
 */
function detailsParts({
  project,
  facts,
  labels,
}: {
  project: ProjectRecord;
  facts: FactRecord[];
  labels: LabelRecord[];
}): {header: string[]; rules: string[]; facts: string[]} {
  const labelName = new Map(labels.map(label => [label.id, label.name]));
  const labelled = (fact: FactRecord) => {
    const names = fact.labelIds.flatMap(id => labelName.get(id) ?? []);
    return names.length > 0 ? ` [${names.join(', ')}]` : '';
  };
  const header = [
    `# Project: ${project.name}`,
    `Folder: ${project.path}`,
    ...(project.folders.length > 0
      ? [`Other folders: ${project.folders.join(', ')}`]
      : []),
    `Tasks start from the branch the project's rules name, given to create_task; without one, from ${project.baseBranch}.`,
  ];

  const rules: string[] = [];
  const ruleFacts = facts.filter(fact => sectionOf(fact.key) === 'rule');
  if (ruleFacts.length === 0) rules.push('None yet.');
  else rules.push('Every agent working on this project must follow these.');
  // A rule's label is its short name; its value says it in full, then why.
  for (const rule of ruleFacts) {
    const said = rule.value ? `: ${rule.value}` : '';
    rules.push(`- ${rule.label}${said}${labelled(rule)} (key: ${rule.key})`);
  }

  const sections = new Map<string, string[]>();
  for (const fact of facts) {
    const section = sectionOf(fact.key);
    if (section === 'rule') continue;
    const line = `- ${fact.label}: ${fact.value}${labelled(fact)} (key: ${fact.key})`;
    sections.set(section, [...(sections.get(section) ?? []), line]);
  }
  const rest = ['## Facts'];
  if (sections.size === 0) rest.push('None yet.');
  for (const [section, sectionLines] of sections) {
    rest.push(`### ${section}`, ...sectionLines);
  }
  rest.push('', '## Labels');
  rest.push(
    labels.length === 0 ? 'None yet.' : labels.map(t => t.name).join(', '),
  );
  return {header, rules, facts: rest};
}
