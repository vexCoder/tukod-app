// The desktop app's API, kept in memory, for the screens' tests. Each
// procedure keeps the contract the real one does: the same results, the same
// order, and the same refusals with the same words. Agents are replaced by
// saved answers: a test says what the agent does on its next turn.
import type {
  BoardWorkItem,
  ContextReport,
  Chat,
  Column,
  ColumnColor,
  Fact,
  Goal,
  Milestone,
  Project,
  Question,
  SessionEvent,
  SessionStatus,
  SessionUpdate,
  Tag,
  Task,
  TaskStatus,
  TestCase,
  TextChunk,
  Transition,
  Workflow,
  WorkflowSummary,
  WorkItem,
} from '@/lib/api';
import type {ApiImplementation, Emit} from './fake-link';

type TaskRecord = Omit<Task, 'key' | 'status'>;
type SessionRecord = Omit<Chat, 'status' | 'queued' | 'title'>;

/**
 * The events of a work item's story its failure is read from, as the real
 * board reads it: the latest refusal or failed action, unless a move came
 * after it. The board's watchers hear of each.
 */
const FAILURE_EVENTS = ['move_refused', 'action_failed', 'moved'];

/** What the agent does on a turn, one step at a time. */
export type AgentStep =
  /** Streams a piece of its message or thought, not yet saved. */
  | {type: 'text'; kind: 'message' | 'thought'; text: string}
  /** A whole message or thought, saved to the log. */
  | {type: 'message' | 'thought'; text: string}
  /** Any other event, saved to the log as it is. */
  | {type: 'event'; event: string; data: unknown}
  /** Asks to run a tool, and waits for the person to answer. */
  | {type: 'permission'; toolCallId: string; title: string};

/** One turn the agent will take: its steps, then it stops. */
interface Turn {
  steps: AgentStep[];
  /** Stays working after its steps until released, if held. */
  held: boolean;
}

/** The workflow tukod saves first, as the real one seeds it. */
export const DEFAULT_COLUMNS: Array<
  Pick<
    Column,
    | 'name'
    | 'kind'
    | 'category'
    | 'color'
    | 'prompt'
    | 'canEdit'
    | 'session'
    | 'x'
    | 'y'
  >
> = [
  {
    name: 'Todo',
    x: 0,
    y: 0,
    kind: 'manual',
    category: 'unstarted',
    color: 'gray',
    prompt: '',
    canEdit: false,
    session: 'item',
  },
  {
    name: 'In progress',
    x: 280,
    y: 0,
    kind: 'agent',
    category: 'started',
    color: 'amber',
    prompt: 'Do this work item.',
    canEdit: true,
    session: 'item',
  },
  {
    name: 'Review',
    x: 560,
    y: 0,
    kind: 'agent',
    category: 'started',
    color: 'indigo',
    prompt: 'Review this work item.',
    canEdit: false,
    session: 'column',
  },
  {
    name: 'Done',
    x: 840,
    y: 0,
    kind: 'manual',
    category: 'done',
    color: 'green',
    prompt: '',
    canEdit: false,
    session: 'item',
  },
];

const DEFAULT_TRANSITIONS: Array<
  Pick<Transition, 'name' | 'trigger' | 'prompt' | 'formLabel'> & {
    from: number;
    to: number;
  }
> = [
  {
    from: 0,
    to: 1,
    name: 'Start',
    trigger: 'manual',
    prompt: '',
    formLabel: null,
  },
  {
    from: 1,
    to: 2,
    name: 'Finish',
    trigger: 'agent_finished',
    prompt: '',
    formLabel: null,
  },
  {
    from: 2,
    to: 3,
    name: 'Approve',
    trigger: 'manual',
    prompt: '',
    formLabel: null,
  },
  {
    from: 2,
    to: 1,
    name: 'Changes requested',
    trigger: 'manual',
    prompt: 'Fix what the review found.',
    formLabel: 'What to fix',
  },
];

/** The last part of a path, on Windows or anywhere else. */
function baseName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** A project's key from its name, like TUK from tukod, as the real one makes it. */
function keyFrom(name: string): string {
  const letters = name.toUpperCase().replace(/[^A-Z0-9]/g, '');
  return letters.replace(/^[0-9]+/, '').slice(0, 3) || 'P';
}

/** A task's status, as the real one works it out. */
function statusOf(
  task: TaskRecord,
  items: WorkItem[],
  columns: Column[],
): TaskStatus {
  if (task.cancelledAt !== null) return 'cancelled';
  if (items.length === 0) return 'planning';
  if (items.every(item => item.approvedAt !== null)) return 'approved';
  const category = (item: WorkItem) =>
    columns.find(c => c.id === item.columnId)?.category ?? null;
  if (items.every(item => category(item) === 'done')) return 'done';
  if (items.some(item => ['started', 'done'].includes(category(item) ?? '')))
    return 'in_progress';
  return 'planning';
}

export class FakeBackend {
  private ids = 0;
  /** What `pickFolder` answers next, in order. `null` is a cancel. */
  readonly picks: Array<string | null> = [];
  /** Folders in git repos: their root and branches. */
  readonly repos: Array<{root: string; branches: string[]}> = [];
  readonly projects: Project[] = [];
  readonly facts: Fact[] = [];
  readonly tags: Tag[] = [];
  readonly workflows: Array<Workflow['workflow']> = [];
  readonly columns: Column[] = [];
  readonly transitions: Transition[] = [];
  readonly tasks: TaskRecord[] = [];
  readonly questions: Question[] = [];
  readonly milestones: Milestone[] = [];
  readonly goals: Goal[] = [];
  readonly workItems: WorkItem[] = [];
  readonly testCases: TestCase[] = [];
  readonly sessions: SessionRecord[] = [];
  readonly events: SessionEvent[] = [];
  /** What a session's agent says fills its context; `null` as one that can't say. */
  context: ContextReport | null = {
    model: 'claude-opus-5-5',
    used: 538_400,
    size: 1_000_000,
    rows: [
      {name: 'System prompt', tokens: 4_100, kind: 'used'},
      {name: 'Messages', tokens: 534_300, kind: 'used'},
      {name: 'Free space', tokens: 428_600, kind: 'free'},
      {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
    ],
    details: [],
  };

  /** What the window was asked to do, in order. */
  readonly windowCalls: string[] = [];
  /** What a board's check exits with and prints, by command. Any other passes. */
  readonly checkResults = new Map<string, {exitCode: number; output: string}>();
  /** Every call made, by path, with its input, in order. */
  readonly calls: Array<{path: string; input: unknown}> = [];

  private readonly status = new Map<
    string,
    {status: SessionStatus; queued: string[]}
  >();
  private readonly turns = new Map<string, Turn[]>();
  private readonly releases = new Map<string, () => void>();
  private readonly toldViews = new Map<string, string>();
  /** The message or thought streaming in now, by session. */
  private readonly drafts = new Map<string, TextChunk>();
  private readonly permissions = new Map<
    string,
    (decision: 'allow' | 'reject') => void
  >();
  private readonly sessionWatchers = new Map<
    string,
    Set<Emit<SessionUpdate>>
  >();
  private readonly boardWatchers = new Map<
    string,
    Set<Emit<BoardWorkItem[]>>
  >();

  /** The API, procedure by procedure, as the screens call it. */
  readonly api: ApiImplementation;

  constructor() {
    this.seedWorkflow('Default');
    this.api = this.implementation();
  }

  // Setting up what a test starts from.

  /** A folder that is a git repo with these branches. */
  addRepo(root: string, branches: string[] = ['main', 'dev']): void {
    this.repos.push({root, branches});
  }

  /** A project, as if added from a repo. */
  addProject(fields: Partial<Project> & Pick<Project, 'name'>): Project {
    const project: Project = {
      id: this.id('project'),
      key: keyFrom(fields.name),
      path: `W:\\work\\${fields.name}`,
      folders: [],
      baseBranch: 'dev',
      ...this.stamps(),
      ...fields,
    };
    this.projects.push(project);
    return project;
  }

  /** A saved workflow with the default columns and transitions. */
  seedWorkflow(name: string, taskId: string | null = null): Workflow {
    const workflow = {id: this.id('workflow'), name, taskId, ...this.stamps()};
    this.workflows.push(workflow);
    const columns = DEFAULT_COLUMNS.map((column, position) => {
      const made: Column = {
        id: this.id('column'),
        workflowId: workflow.id,
        position,
        onEnter: [],
        onLeave: [],
        ...column,
        ...this.stamps(),
      };
      this.columns.push(made);
      return made;
    });
    for (const t of DEFAULT_TRANSITIONS) {
      this.transitions.push({
        id: this.id('transition'),
        workflowId: workflow.id,
        fromColumnId: columns[t.from]!.id,
        toColumnId: columns[t.to]!.id,
        name: t.name,
        trigger: t.trigger,
        prompt: t.prompt,
        formLabel: t.formLabel,
        before: [],
        after: [],
        ...this.stamps(),
      });
    }
    return this.workflowOf(workflow.id);
  }

  /** The agent's next turn in the session: these steps, then it stops. */
  agentWill(sessionId: string, ...steps: AgentStep[]): void {
    this.queueTurn(sessionId, {steps, held: false});
  }

  /** The agent's next turn: these steps, then it keeps working until released. */
  agentHolds(sessionId: string, ...steps: AgentStep[]): void {
    this.queueTurn(sessionId, {steps, held: true});
  }

  /** Ends a held turn. */
  release(sessionId: string): void {
    this.releases.get(sessionId)?.();
  }

  /** Something the agent does now, outside a turn the person started. */
  agentDoes(sessionId: string, step: AgentStep): void {
    void this.runStep(sessionId, step);
  }

  /** Changes a work item as the board's agents would, and tells the board. */
  changeWorkItem(
    taskId: string,
    number: number,
    changes: Partial<WorkItem>,
  ): void {
    Object.assign(this.workItem(taskId, number), changes, {
      updatedAt: new Date(),
    });
    this.boardChanged(taskId);
  }

  /** A session a work item's agent works in, as starting it makes one. */
  addWorkItemSession(taskId: string, number: number): Chat {
    const item = this.workItem(taskId, number);
    const task = this.task(taskId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      workItemId: item.id,
      columnId: null,
      agent: 'claude-code',
      agentSessionId: null,
      ...this.stamps(),
    };
    this.sessions.push(session);
    this.boardChanged(taskId);
    return this.chatOf(session);
  }

  /** Sets what a session is doing, as its agent would. */
  setStatus(
    sessionId: string,
    status: SessionStatus,
    queued: string[] = [],
  ): void {
    this.status.set(sessionId, {status, queued});
    this.emitSession(sessionId, {type: 'status', status, queued});
    const session = this.session(sessionId);
    if (session.workItemId !== null) {
      const item = this.workItems.find(w => w.id === session.workItemId);
      if (item) this.boardChanged(item.taskId);
    }
  }

  // The API.

  private implementation(): ApiImplementation {
    const calls = this.calls;
    // Each call is recorded, then answered a turn later. As over IPC, what
    // goes each way is a copy: the screens never hold what the backend keeps.
    const call =
      <I, O>(path: string, run: (input: I) => O | Promise<O>) =>
      async (input: I): Promise<O> => {
        calls.push({path, input});
        await Promise.resolve();
        return structuredClone(await run(structuredClone(input)));
      };
    return {
      dialogs: {
        pickFolder: call(
          'dialogs.pickFolder',
          () => this.picks.shift() ?? null,
        ),
      },
      window: {
        minimize: call('window.minimize', () => {
          this.windowCalls.push('minimize');
        }),
        toggleMaximize: call('window.toggleMaximize', () => {
          this.windowCalls.push('toggleMaximize');
        }),
        close: call('window.close', () => {
          this.windowCalls.push('close');
        }),
      },
      projects: {
        inspectFolder: call('projects.inspectFolder', ({folder}) =>
          this.inspect(folder),
        ),
        addProject: call('projects.addProject', input => {
          const {root, branches} = this.inspect(input.folder);
          if (
            input.baseBranch !== undefined &&
            !branches.includes(input.baseBranch)
          ) {
            throw new Error(`${root} has no branch "${input.baseBranch}".`);
          }
          // As the real one: without a word, the branch the repo is on, which
          // here is its first.
          return this.newProject({
            ...input,
            folder: root,
            baseBranch: input.baseBranch ?? branches[0] ?? 'main',
          });
        }),
        createProject: call('projects.createProject', input => {
          if (this.repoOf(input.folder)) {
            throw new Error(
              `${input.folder} is already in a git repo. Add it instead.`,
            );
          }
          // On git's own default branch without one, as the real one.
          const baseBranch = input.baseBranch ?? 'main';
          this.addRepo(input.folder, [baseBranch]);
          return this.newProject({...input, baseBranch});
        }),
        listProjects: call('projects.listProjects', () => [...this.projects]),
        getProject: call(
          'projects.getProject',
          ({id}) => this.projects.find(p => p.id === id) ?? null,
        ),
        updateProject: call('projects.updateProject', ({id, ...edit}) => {
          const project = this.project(id);
          if (edit.name !== undefined) {
            if (edit.name.trim() === '')
              throw new Error('A project needs a name.');
            project.name = edit.name.trim();
          }
          if (edit.folders !== undefined) project.folders = [...edit.folders];
          project.updatedAt = new Date();
        }),
        facts: {
          listFacts: call('projects.facts.listFacts', ({projectId}) => {
            this.project(projectId);
            // Copies, as IPC sends them: the cache never holds the backend's own.
            return this.facts
              .filter(f => f.projectId === projectId)
              .sort((a, b) => a.position - b.position)
              .map(f => ({...f, tagIds: [...f.tagIds]}));
          }),
          setFact: call('projects.facts.setFact', ({projectId, ...given}) => {
            if (!/^[a-z0-9-]+(\.[a-z0-9-]+)*$/.test(given.key)) {
              throw new Error(
                `"${given.key}" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.`,
              );
            }
            const input = {
              ...given,
              label: given.label.trim(),
              value: given.value.trim(),
            };
            this.project(projectId);
            if (input.label === '') throw new Error('A fact needs a label.');
            const old = this.facts.find(
              f => f.projectId === projectId && f.key === input.key,
            );
            const tagIds = [...(input.tagIds ?? [])];
            if (old) {
              Object.assign(old, {
                label: input.label,
                value: input.value,
                tagIds,
                updatedAt: new Date(),
              });
              return {...old, tagIds: [...old.tagIds]};
            }
            const fact: Fact = {
              id: this.id('fact'),
              projectId,
              key: input.key,
              label: input.label,
              value: input.value,
              tagIds,
              position:
                Math.max(
                  0,
                  ...this.facts
                    .filter(f => f.projectId === projectId)
                    .map(f => f.position),
                ) + 1,
              ...this.stamps(),
            };
            this.facts.push(fact);
            return {...fact, tagIds: [...fact.tagIds]};
          }),
          removeFact: call('projects.facts.removeFact', ({projectId, key}) => {
            const at = this.facts.findIndex(
              f => f.projectId === projectId && f.key === key,
            );
            if (at < 0) throw new Error(`The project has no fact "${key}".`);
            this.facts.splice(at, 1);
          }),
        },
        tags: {
          listTags: call('projects.tags.listTags', ({projectId}) => {
            this.project(projectId);
            return this.tags
              .filter(t => t.projectId === projectId)
              .map(t => ({...t}));
          }),
          addTag: call('projects.tags.addTag', ({projectId, name}) => {
            this.project(projectId);
            const tag: Tag = {
              id: this.id('tag'),
              projectId,
              name: this.tagName(projectId, name),
              ...this.stamps(),
            };
            this.tags.push(tag);
            return {...tag};
          }),
          renameTag: call('projects.tags.renameTag', ({id, name}) => {
            const tag = this.tag(id);
            tag.name = this.tagName(tag.projectId, name, id);
            tag.updatedAt = new Date();
          }),
          removeTag: call('projects.tags.removeTag', ({id}) => {
            this.tag(id);
            this.tags.splice(
              this.tags.findIndex(t => t.id === id),
              1,
            );
            for (const fact of this.facts) {
              fact.tagIds = fact.tagIds.filter(t => t !== id);
            }
            for (const item of this.workItems) {
              item.tagIds = item.tagIds.filter(t => t !== id);
            }
          }),
        },
      },
      sessions: {
        getProjectSession: call('sessions.getProjectSession', ({projectId}) => {
          const chats = this.chatsOf(projectId);
          return chats.at(-1) ?? this.newChat(projectId);
        }),
        listProjectSessions: call(
          'sessions.listProjectSessions',
          ({projectId}) => this.chatsOf(projectId),
        ),
        createProjectSession: call(
          'sessions.createProjectSession',
          ({projectId}) => this.newChat(projectId),
        ),
        sendMessage: call('sessions.sendMessage', input => this.send(input)),
        removeSession: call('sessions.removeSession', ({sessionId}) => {
          // As the real one: only a chat, its turn stopped first, its log gone.
          const session = this.session(sessionId);
          if (session.workItemId !== null) {
            throw new Error(
              `Session ${sessionId} is a work item's, not one of the project's chats.`,
            );
          }
          this.stop(sessionId);
          this.sessions.splice(this.sessions.indexOf(session), 1);
          for (let at = this.events.length - 1; at >= 0; at -= 1) {
            if (this.events[at]!.sessionId === sessionId) {
              this.events.splice(at, 1);
            }
          }
        }),
        stopSession: call('sessions.stopSession', ({sessionId}) => {
          this.stop(sessionId);
        }),
        stopAllSessions: call('sessions.stopAllSessions', () => {
          for (const session of this.sessions) this.stop(session.id);
        }),
        readContext: call('sessions.readContext', ({sessionId}) => {
          this.session(sessionId);
          // As the real one, the agent's answer is kept in the log.
          if (this.context) this.log(sessionId, 'context', this.context);
          return this.context;
        }),
        lastContext: call('sessions.lastContext', ({sessionId}) => {
          this.session(sessionId);
          const last = this.events.findLast(
            e => e.sessionId === sessionId && e.type === 'context',
          );
          return last
            ? {report: last.data as ContextReport, at: last.createdAt}
            : null;
        }),
        answerPermission: call(
          'sessions.answerPermission',
          ({sessionId, toolCallId, decision}) => {
            const answer = this.permissions.get(`${sessionId}:${toolCallId}`);
            if (!answer) {
              throw new Error(
                `The session isn't waiting for an answer about "${toolCallId}".`,
              );
            }
            answer(decision);
          },
        ),
        watchEvents: ({sessionId, after}, emit) => {
          this.calls.push({
            path: 'sessions.watchEvents',
            input: {sessionId, after},
          });
          this.session(sessionId);
          const {status, queued} = this.statusOf(sessionId);
          emit({type: 'status', status, queued});
          for (const event of this.events) {
            if (event.sessionId === sessionId && event.seq > (after ?? 0)) {
              emit({type: 'event', event});
            }
          }
          // As the real one, then the text streaming in so far.
          const draft = this.drafts.get(sessionId);
          if (draft) emit({type: 'text', chunk: draft});
          const watchers = this.sessionWatchers.get(sessionId) ?? new Set();
          this.sessionWatchers.set(sessionId, watchers);
          watchers.add(emit);
          return () => watchers.delete(emit);
        },
      },
      tasks: {
        listTasks: call('tasks.listTasks', ({projectId}) => {
          this.project(projectId);
          return this.tasks
            .filter(t => t.projectId === projectId)
            .sort((a, b) => a.number - b.number)
            .map(t => this.stateOf(t));
        }),
        getTask: call('tasks.getTask', ({id}) => {
          const task = this.tasks.find(t => t.id === id);
          return task ? this.stateOf(task) : null;
        }),
        createTask: call('tasks.createTask', ({projectId, ...input}) => {
          const title = input.title.trim();
          if (title === '') throw new Error('A task needs a title.');
          const project = this.project(projectId);
          // As the real one: the workflow and the branch it starts from are
          // checked before the task is made, so a refused one leaves nothing.
          if (input.workflowId !== undefined) this.workflowOf(input.workflowId);
          const repo = this.repoOf(project.path);
          const from = input.from?.trim() || project.baseBranch;
          if (repo && !repo.branches.includes(from)) {
            throw new Error(
              `There is no branch "${from}" to make the task's worktree from. A new repo has none until its first commit.`,
            );
          }
          const number =
            Math.max(
              0,
              ...this.tasks
                .filter(t => t.projectId === projectId)
                .map(t => t.number),
            ) + 1;
          const task: TaskRecord = {
            id: this.id('task'),
            projectId,
            number,
            title,
            goal: input.goal?.trim() ?? '',
            scope: input.scope?.trim() ?? '',
            type: input.type,
            cancelledAt: null,
            worktreePath: `W:\\worktrees\\${project.key}-${number}`,
            ...this.stamps(),
          };
          this.tasks.push(task);
          const workflow =
            input.workflowId ?? this.workflows.find(w => w.taskId === null)?.id;
          if (workflow) this.copyWorkflow(workflow, task.id);
          return this.stateOf(task);
        }),
        updateTask: call('tasks.updateTask', ({id, ...edit}) => {
          const task = this.task(id);
          if (edit.title !== undefined) {
            if (edit.title.trim() === '')
              throw new Error('A task needs a title.');
            edit.title = edit.title.trim();
          }
          Object.assign(task, edit, {updatedAt: new Date()});
        }),
        cancelTask: call('tasks.cancelTask', ({id}) => {
          this.task(id).cancelledAt = new Date();
        }),
        restoreTask: call('tasks.restoreTask', ({id}) => {
          this.task(id).cancelledAt = null;
        }),
        removeTask: call('tasks.removeTask', ({id}) => {
          this.task(id);
          this.tasks.splice(
            this.tasks.findIndex(t => t.id === id),
            1,
          );
        }),
        questions: {
          listQuestions: call('tasks.questions.listQuestions', ({taskId}) =>
            this.byTask(this.questions, taskId),
          ),
          askQuestion: call(
            'tasks.questions.askQuestion',
            ({taskId, ...input}) => {
              this.task(taskId);
              if (input.text.trim() === '')
                throw new Error('A question needs its text.');
              const options = (input.options ?? []).map(o => ({
                label: o.label,
                description: o.description ?? null,
              }));
              if (options.some(o => o.label.trim() === '')) {
                throw new Error('Every option needs a label.');
              }
              const question: Question = {
                id: this.id('question'),
                taskId,
                number: this.nextNumber(this.questions, taskId),
                text: input.text.trim(),
                options,
                multiple: input.multiple ?? false,
                chosenOptions: [],
                customAnswer: null,
                answeredAt: null,
                workItemId: null,
                sessionId: null,
                ...this.stamps(),
              };
              this.questions.push(question);
              return question;
            },
          ),
          answerQuestion: call(
            'tasks.questions.answerQuestion',
            ({taskId, number, answer}) => {
              const question = this.numbered(
                this.questions,
                taskId,
                number,
                'question Q',
              );
              const options = answer.options ?? [];
              const text = answer.text?.trim() || null;
              if (options.length === 0 && text === null) {
                throw new Error(
                  'An answer needs at least one of the options, or its own words.',
                );
              }
              for (const option of options) {
                if (option >= question.options.length) {
                  throw new Error(`Q${number} has no option ${option + 1}.`);
                }
              }
              if (!question.multiple && options.length > 1) {
                throw new Error(`Q${number} takes one option, not several.`);
              }
              Object.assign(question, {
                chosenOptions: options,
                customAnswer: text,
                answeredAt: new Date(),
                updatedAt: new Date(),
              });
              // As the real one, the session that asked hears the answer.
              if (question.sessionId !== null) {
                const said = [
                  ...options.flatMap(at => question.options[at]?.label ?? []),
                  ...(text === null ? [] : [text]),
                ].join(', ');
                this.log(question.sessionId, 'question_answered', {
                  number,
                  answer: said,
                });
              }
              return question;
            },
          ),
          removeQuestion: call(
            'tasks.questions.removeQuestion',
            ({taskId, number}) => {
              this.remove(
                this.questions,
                this.numbered(this.questions, taskId, number, 'question Q'),
              );
            },
          ),
        },
        milestones: {
          listMilestones: call('tasks.milestones.listMilestones', ({taskId}) =>
            this.byTask(this.milestones, taskId),
          ),
          addMilestone: call(
            'tasks.milestones.addMilestone',
            ({taskId, title, description}) => {
              this.task(taskId);
              if (title.trim() === '')
                throw new Error('A milestone needs a title.');
              const milestone: Milestone = {
                id: this.id('milestone'),
                taskId,
                number: this.nextNumber(this.milestones, taskId),
                title: title.trim(),
                description: description ?? '',
                ...this.stamps(),
              };
              this.milestones.push(milestone);
              return milestone;
            },
          ),
          updateMilestone: call(
            'tasks.milestones.updateMilestone',
            ({taskId, number, ...edit}) => {
              const milestone = this.numbered(
                this.milestones,
                taskId,
                number,
                'milestone M',
              );
              if (edit.title !== undefined && edit.title.trim() === '') {
                throw new Error('A milestone needs a title.');
              }
              Object.assign(milestone, edit, {updatedAt: new Date()});
            },
          ),
          removeMilestone: call(
            'tasks.milestones.removeMilestone',
            ({taskId, number}) => {
              const milestone = this.numbered(
                this.milestones,
                taskId,
                number,
                'milestone M',
              );
              this.remove(this.milestones, milestone);
              for (const item of this.workItems) {
                if (item.milestoneId === milestone.id) item.milestoneId = null;
              }
            },
          ),
        },
        goals: {
          listGoals: call('tasks.goals.listGoals', ({taskId}) =>
            this.byTask(this.goals, taskId),
          ),
          addGoal: call(
            'tasks.goals.addGoal',
            ({taskId, text, description}) => {
              this.task(taskId);
              if (text.trim() === '') throw new Error('A goal needs its text.');
              const goal: Goal = {
                id: this.id('goal'),
                taskId,
                number: this.nextNumber(this.goals, taskId),
                text: text.trim(),
                description: description ?? '',
                ...this.stamps(),
              };
              this.goals.push(goal);
              return goal;
            },
          ),
          updateGoal: call(
            'tasks.goals.updateGoal',
            ({taskId, number, ...edit}) => {
              const goal = this.numbered(this.goals, taskId, number, 'goal G');
              if (edit.text !== undefined && edit.text.trim() === '') {
                throw new Error('A goal needs its text.');
              }
              Object.assign(goal, edit, {updatedAt: new Date()});
            },
          ),
          removeGoal: call('tasks.goals.removeGoal', ({taskId, number}) => {
            const goal = this.numbered(this.goals, taskId, number, 'goal G');
            this.remove(this.goals, goal);
            for (const item of this.workItems) {
              item.goalIds = item.goalIds.filter(g => g !== goal.id);
            }
          }),
        },
        workItems: {
          listWorkItems: call('tasks.workItems.listWorkItems', ({taskId}) =>
            this.byTask(this.workItems, taskId),
          ),
          addWorkItem: call(
            'tasks.workItems.addWorkItem',
            ({taskId, ...input}) => {
              this.task(taskId);
              if (input.title.trim() === '')
                throw new Error('A work item needs a title.');
              const board = this.boardOf(taskId);
              const first = board?.columns.find(
                c => c.category === 'unstarted',
              );
              const item: WorkItem = {
                id: this.id('item'),
                taskId,
                number: this.nextNumber(this.workItems, taskId),
                title: input.title.trim(),
                description: input.description ?? '',
                columnId: first?.id ?? board?.columns[0]?.id ?? null,
                milestoneId: this.milestoneId(taskId, input.milestone),
                goalIds: this.goalIds(taskId, input.goals),
                tagIds: input.tagIds ?? [],
                approvedAt: null,
                outcome: null,
                pendingTransitionId: null,
                ...this.stamps(),
              };
              this.workItems.push(item);
              this.boardChanged(taskId);
              return item;
            },
          ),
          updateWorkItem: call(
            'tasks.workItems.updateWorkItem',
            ({taskId, number, ...edit}) => {
              const item = this.workItem(taskId, number);
              if (edit.title !== undefined) {
                if (edit.title.trim() === '')
                  throw new Error('A work item needs a title.');
                item.title = edit.title.trim();
              }
              if (edit.description !== undefined)
                item.description = edit.description;
              if (edit.milestone !== undefined) {
                item.milestoneId = this.milestoneId(taskId, edit.milestone);
              }
              if (edit.goals !== undefined)
                item.goalIds = this.goalIds(taskId, edit.goals);
              if (edit.tagIds !== undefined) item.tagIds = edit.tagIds;
              item.updatedAt = new Date();
              this.boardChanged(taskId);
            },
          ),
          approveWorkItem: call(
            'tasks.workItems.approveWorkItem',
            ({taskId, number}) => {
              this.workItem(taskId, number).approvedAt = new Date();
              this.boardChanged(taskId);
            },
          ),
          unapproveWorkItem: call(
            'tasks.workItems.unapproveWorkItem',
            ({taskId, number}) => {
              this.workItem(taskId, number).approvedAt = null;
              this.boardChanged(taskId);
            },
          ),
          removeWorkItem: call(
            'tasks.workItems.removeWorkItem',
            ({taskId, number}) => {
              this.remove(this.workItems, this.workItem(taskId, number));
              this.boardChanged(taskId);
            },
          ),
        },
        testCases: {
          listTestCases: call(
            'tasks.testCases.listTestCases',
            ({taskId, number}) => {
              const item = this.workItem(taskId, number);
              return this.testCases
                .filter(t => t.workItemId === item.id)
                .sort((a, b) => a.number - b.number);
            },
          ),
          addTestCase: call(
            'tasks.testCases.addTestCase',
            ({taskId, number, text, expected}) => {
              const item = this.workItem(taskId, number);
              if (text.trim() === '') {
                throw new Error('A test case needs to say what it tests.');
              }
              const testCase: TestCase = {
                id: this.id('test'),
                workItemId: item.id,
                number:
                  Math.max(
                    0,
                    ...this.testCases
                      .filter(t => t.workItemId === item.id)
                      .map(t => t.number),
                  ) + 1,
                text: text.trim(),
                expected: expected ?? '',
                status: 'untested',
                note: null,
                ...this.stamps(),
              };
              this.testCases.push(testCase);
              this.boardChanged(taskId);
              return testCase;
            },
          ),
          updateTestCase: call(
            'tasks.testCases.updateTestCase',
            ({taskId, number, testCase, ...edit}) => {
              const found = this.testCase(taskId, number, testCase);
              Object.assign(found, edit, {updatedAt: new Date()});
              this.boardChanged(taskId);
            },
          ),
          removeTestCase: call(
            'tasks.testCases.removeTestCase',
            ({taskId, number, testCase}) => {
              this.remove(
                this.testCases,
                this.testCase(taskId, number, testCase),
              );
              this.boardChanged(taskId);
            },
          ),
        },
        board: {
          getBoard: call('tasks.board.getBoard', ({taskId}) =>
            this.boardOf(taskId),
          ),
          listWorkItems: call('tasks.board.listWorkItems', ({taskId}) =>
            this.boardItems(taskId),
          ),
          watchBoard: ({taskId}, emit) => {
            this.calls.push({path: 'tasks.board.watchBoard', input: {taskId}});
            emit(this.boardItems(taskId));
            const watchers = this.boardWatchers.get(taskId) ?? new Set();
            this.boardWatchers.set(taskId, watchers);
            watchers.add(emit);
            return () => watchers.delete(emit);
          },
          moveWorkItem: call(
            'tasks.board.moveWorkItem',
            ({taskId, number, transitionId, form}) => {
              const item = this.workItem(taskId, number);
              const transition = this.transitions.find(
                t => t.id === transitionId,
              );
              if (!transition) {
                throw new Error(
                  `The workflow has no transition "${transitionId}".`,
                );
              }
              if (transition.trigger !== 'manual') {
                throw new Error(
                  `"${transition.name}" isn't a manual transition: it is followed when its time comes.`,
                );
              }
              if (transition.fromColumnId !== item.columnId) {
                throw new Error(
                  `W${number} isn't in the column "${transition.name}" leaves from.`,
                );
              }
              if (transition.formLabel !== null && !form?.trim()) {
                throw new Error(`Fill in "${transition.formLabel}" first.`);
              }
              const refusal = this.refusalOf(item, transition);
              if (refusal) {
                return {
                  moved: false,
                  columnId: item.columnId,
                  failure: refusal,
                };
              }
              item.updatedAt = new Date();
              this.moveAlong(item, transition);
              return {moved: true, columnId: item.columnId, failure: null};
            },
          ),
          startWorkItems: call(
            'tasks.board.startWorkItems',
            ({taskId, numbers}) =>
              [...new Set(numbers)].map(number => {
                const item = this.workItem(taskId, number);
                const result = (reason: string | null, started = false) => ({
                  number,
                  started,
                  reason,
                });
                // As the real one: along the way out that leads to a started column.
                const from = this.columns.find(c => c.id === item.columnId);
                if (!from) return result('It is in no column.');
                if (from.category !== 'unstarted') {
                  return result(`It is in "${from.name}" already.`);
                }
                const ways = this.transitions.filter(
                  t => t.fromColumnId === from.id && t.trigger === 'manual',
                );
                const start =
                  ways.find(
                    t =>
                      this.columns.find(c => c.id === t.toColumnId)
                        ?.category === 'started',
                  ) ?? ways[0];
                if (!start) {
                  return result(
                    `No transition the person can take leads out of "${from.name}".`,
                  );
                }
                if (start.formLabel !== null) {
                  return result(
                    `"${start.name}" needs "${start.formLabel}" filled in.`,
                  );
                }
                const refusal = this.refusalOf(item, start);
                if (refusal) return result(refusal.message);
                this.moveAlong(item, start);
                return result(null, true);
              }),
          ),
          commentOnWorkItem: call(
            'tasks.board.commentOnWorkItem',
            ({taskId, number, text}) => {
              const item = this.workItem(taskId, number);
              const said = text.trim();
              if (said === '')
                throw new Error('A comment needs something to say.');
              const session =
                this.sessions.filter(s => s.workItemId === item.id).at(-1) ??
                this.addWorkItemSession(taskId, number);
              void this.send({
                sessionId: session.id,
                text: said,
                whenBusy: 'interrupt',
              });
              return this.chatOf(this.session(session.id));
            },
          ),
          saveAsWorkflow: call(
            'tasks.board.saveAsWorkflow',
            ({taskId, name}) => {
              if (name.trim() === '')
                throw new Error('A workflow needs a name.');
              const board = this.boardOf(taskId);
              if (!board) throw new Error(`There is no workflow "${taskId}".`);
              const copy = this.copyWorkflow(
                board.workflow.id,
                null,
                name.trim(),
              );
              return copy.workflow;
            },
          ),
        },
      },
      workflows: {
        listWorkflows: call(
          'workflows.listWorkflows',
          () =>
            this.workflows.filter(w => w.taskId === null) as WorkflowSummary[],
        ),
        getWorkflow: call('workflows.getWorkflow', ({id}) =>
          this.workflowOf(id),
        ),
        createWorkflow: call('workflows.createWorkflow', ({name}) => {
          if (name.trim() === '') throw new Error('A workflow needs a name.');
          const workflow = {
            id: this.id('workflow'),
            name: name.trim(),
            taskId: null,
            ...this.stamps(),
          };
          this.workflows.push(workflow);
          return workflow;
        }),
        renameWorkflow: call('workflows.renameWorkflow', ({id, name}) => {
          if (name.trim() === '') throw new Error('A workflow needs a name.');
          this.workflowOf(id).workflow.name = name.trim();
        }),
        removeWorkflow: call('workflows.removeWorkflow', ({id}) => {
          const {workflow, columns, transitions} = this.workflowOf(id);
          // A board goes only with its task.
          if (workflow.taskId !== null) {
            throw new Error(`There is no workflow "${id}".`);
          }
          this.remove(this.workflows, workflow);
          for (const c of columns) this.remove(this.columns, c);
          for (const t of transitions) this.remove(this.transitions, t);
        }),
        columns: {
          addColumn: call(
            'workflows.columns.addColumn',
            ({workflowId, ...input}) => {
              const {columns} = this.workflowOf(workflowId);
              if (input.name.trim() === '')
                throw new Error('A column needs a name.');
              const column: Column = {
                id: this.id('column'),
                workflowId,
                position: columns.length,
                x: Math.max(-280, ...columns.map(c => c.x)) + 280,
                y: 0,
                kind: 'manual',
                category: 'started',
                color: 'gray' as ColumnColor,
                prompt: '',
                canEdit: false,
                session: 'item',
                onEnter: [],
                onLeave: [],
                ...input,
                name: input.name.trim(),
                ...this.stamps(),
              };
              this.columns.push(column);
              return column;
            },
          ),
          updateColumn: call(
            'workflows.columns.updateColumn',
            ({id, ...edit}) => {
              const column = this.columns.find(c => c.id === id);
              if (!column)
                throw new Error(`The workflow has no column "${id}".`);
              if (edit.name !== undefined && edit.name.trim() === '') {
                throw new Error('A column needs a name.');
              }
              Object.assign(
                column,
                edit,
                edit.name !== undefined && {name: edit.name.trim()},
                {updatedAt: new Date()},
              );
            },
          ),
          removeColumn: call('workflows.columns.removeColumn', ({id}) => {
            const column = this.columns.find(c => c.id === id);
            if (!column) throw new Error(`The workflow has no column "${id}".`);
            if (this.workItems.some(w => w.columnId === id)) {
              throw new Error(
                'Work items are in that column. Move them out before removing it.',
              );
            }
            this.remove(this.columns, column);
            for (const t of this.transitions.filter(
              t => t.fromColumnId === id || t.toColumnId === id,
            )) {
              this.remove(this.transitions, t);
            }
          }),
        },
        transitions: {
          addTransition: call(
            'workflows.transitions.addTransition',
            ({workflowId, fromColumnId, toColumnId, ...input}) => {
              if (fromColumnId === toColumnId) {
                throw new Error(
                  "A transition can't lead back into the column it leaves.",
                );
              }
              const {columns} = this.workflowOf(workflowId);
              const from = columns.find(c => c.id === fromColumnId);
              const to = columns.find(c => c.id === toColumnId);
              if (!from)
                throw new Error(
                  `The workflow has no column "${fromColumnId}".`,
                );
              if (!to)
                throw new Error(`The workflow has no column "${toColumnId}".`);
              if (
                this.transitions.some(
                  t =>
                    t.fromColumnId === fromColumnId &&
                    t.toColumnId === toColumnId,
                )
              ) {
                throw new Error(
                  `There is already a transition from "${from.name}" to "${to.name}".`,
                );
              }
              const transition: Transition = {
                id: this.id('transition'),
                workflowId,
                fromColumnId,
                toColumnId,
                trigger: 'manual',
                prompt: '',
                formLabel: null,
                before: [],
                after: [],
                ...input,
                // Named after the column it leads to, unless named.
                name: input.name?.trim() || to.name,
                ...this.stamps(),
              };
              this.transitions.push(transition);
              return transition;
            },
          ),
          updateTransition: call(
            'workflows.transitions.updateTransition',
            ({id, ...edit}) => {
              const transition = this.transitions.find(t => t.id === id);
              if (!transition) {
                throw new Error(`The workflow has no transition "${id}".`);
              }
              // A blank name, or form label, is none.
              Object.assign(
                transition,
                edit,
                edit.name !== undefined && {name: edit.name.trim()},
                edit.formLabel !== undefined && {
                  formLabel: edit.formLabel?.trim() || null,
                },
                {updatedAt: new Date()},
              );
            },
          ),
          removeTransition: call(
            'workflows.transitions.removeTransition',
            ({id}) => {
              const transition = this.transitions.find(t => t.id === id);
              if (!transition) {
                throw new Error(`The workflow has no transition "${id}".`);
              }
              this.remove(this.transitions, transition);
            },
          ),
        },
      },
    };
  }

  // Projects.

  private repoOf(folder: string) {
    return this.repos.find(
      r =>
        folder === r.root ||
        folder.startsWith(`${r.root}\\`) ||
        folder.startsWith(`${r.root}/`),
    );
  }

  private inspect(folder: string): {root: string; branches: string[]} {
    const repo = this.repoOf(folder);
    if (!repo) throw new Error(`${folder} is not in a git repo.`);
    return {root: repo.root, branches: [...repo.branches]};
  }

  private newProject(input: {
    folder: string;
    baseBranch: string;
    name?: string | undefined;
    key?: string | undefined;
    folders?: string[] | undefined;
  }): Project {
    if (this.projects.some(p => p.path === input.folder)) {
      throw new Error(`${input.folder} is already a project.`);
    }
    const name = (input.name ?? baseName(input.folder)).trim();
    if (name === '') throw new Error('A project needs a name.');
    let key = input.key?.trim();
    if (key !== undefined && this.projects.some(p => p.key === key)) {
      throw new Error(`Another project already has the key "${key}".`);
    }
    for (let n = 1; key === undefined; n += 1) {
      const candidate = n === 1 ? keyFrom(name) : `${keyFrom(name)}${n}`;
      if (!this.projects.some(p => p.key === candidate)) key = candidate;
    }
    return this.addProject({
      name,
      key,
      path: input.folder,
      baseBranch: input.baseBranch,
      folders: input.folders ?? [],
    });
  }

  private project(id: string): Project {
    const project = this.projects.find(p => p.id === id);
    if (!project) throw new Error(`There is no project "${id}".`);
    return project;
  }

  private tag(id: string): Tag {
    const tag = this.tags.find(t => t.id === id);
    if (!tag) throw new Error(`There is no tag "${id}".`);
    return tag;
  }

  private tagName(projectId: string, name: string, self?: string): string {
    const trimmed = name.trim();
    if (trimmed === '') throw new Error('A tag needs a name.');
    if (
      this.tags.some(
        t => t.projectId === projectId && t.name === trimmed && t.id !== self,
      )
    ) {
      throw new Error(`The project already has a tag "${trimmed}".`);
    }
    return trimmed;
  }

  // Tasks.

  private task(id: string): TaskRecord {
    const task = this.tasks.find(t => t.id === id);
    if (!task) throw new Error(`There is no task "${id}".`);
    return task;
  }

  private stateOf(task: TaskRecord): Task {
    const project = this.project(task.projectId);
    const items = this.byTask(this.workItems, task.id);
    const columns = this.boardOf(task.id)?.columns ?? [];
    return {
      ...task,
      key: `${project.key}-${task.number}`,
      status: statusOf(task, items, columns),
    };
  }

  private byTask<T extends {taskId: string; number: number}>(
    all: T[],
    taskId: string,
  ): T[] {
    this.task(taskId);
    return all
      .filter(x => x.taskId === taskId)
      .sort((a, b) => a.number - b.number);
  }

  private nextNumber(
    all: Array<{taskId: string; number: number}>,
    taskId: string,
  ) {
    return (
      Math.max(0, ...all.filter(x => x.taskId === taskId).map(x => x.number)) +
      1
    );
  }

  private numbered<T extends {taskId: string; number: number}>(
    all: T[],
    taskId: string,
    number: number,
    what: string,
  ): T {
    this.task(taskId);
    const found = all.find(x => x.taskId === taskId && x.number === number);
    if (!found) throw new Error(`The task has no ${what}${number}.`);
    return found;
  }

  private workItem(taskId: string, number: number): WorkItem {
    return this.numbered(this.workItems, taskId, number, 'work item W');
  }

  private testCase(taskId: string, number: number, testCase: number): TestCase {
    const item = this.workItem(taskId, number);
    const found = this.testCases.find(
      t => t.workItemId === item.id && t.number === testCase,
    );
    if (!found) throw new Error(`The work item has no test case T${testCase}.`);
    return found;
  }

  private milestoneId(taskId: string, number: number | null | undefined) {
    if (number === null || number === undefined) return null;
    return this.numbered(this.milestones, taskId, number, 'milestone M').id;
  }

  private goalIds(taskId: string, numbers: number[] | undefined): string[] {
    return (numbers ?? []).map(
      n => this.numbered(this.goals, taskId, n, 'goal G').id,
    );
  }

  private remove<T>(all: T[], item: T): void {
    all.splice(all.indexOf(item), 1);
  }

  // Workflows and boards.

  private workflowOf(id: string): Workflow {
    const workflow = this.workflows.find(w => w.id === id);
    if (!workflow) throw new Error(`There is no workflow "${id}".`);
    return {
      workflow,
      columns: this.columns
        .filter(c => c.workflowId === id)
        .sort((a, b) => a.position - b.position),
      transitions: this.transitions.filter(t => t.workflowId === id),
    };
  }

  private boardOf(taskId: string): Workflow | null {
    const board = this.workflows.find(w => w.taskId === taskId);
    return board ? this.workflowOf(board.id) : null;
  }

  private copyWorkflow(
    fromId: string,
    taskId: string | null,
    name?: string,
  ): Workflow {
    const from = this.workflowOf(fromId);
    const workflow = {
      id: this.id('workflow'),
      name: name ?? from.workflow.name,
      taskId,
      ...this.stamps(),
    };
    this.workflows.push(workflow);
    const ids = new Map<string, string>();
    for (const column of from.columns) {
      const id = this.id('column');
      ids.set(column.id, id);
      this.columns.push({
        ...column,
        id,
        workflowId: workflow.id,
        ...this.stamps(),
      });
    }
    for (const t of from.transitions) {
      this.transitions.push({
        ...t,
        id: this.id('transition'),
        workflowId: workflow.id,
        fromColumnId: ids.get(t.fromColumnId)!,
        toColumnId: ids.get(t.toColumnId)!,
        ...this.stamps(),
      });
    }
    return this.workflowOf(workflow.id);
  }

  private boardItems(taskId: string): BoardWorkItem[] {
    return this.byTask(this.workItems, taskId).map(item => {
      const sessions = this.sessions.filter(s => s.workItemId === item.id);
      const cases = this.testCases.filter(t => t.workItemId === item.id);
      return {
        ...item,
        sessions: sessions.map(s => this.chatOf(s)),
        failure: this.failureOf(sessions),
        tests: {
          passed: cases.filter(t => t.status === 'passed').length,
          total: cases.length,
        },
      };
    });
  }

  /**
   * What went wrong with a work item's last move, as the real board reads
   * it from its own session's log. `null` without a session of its own.
   */
  private failureOf(
    sessions: readonly SessionRecord[],
  ): BoardWorkItem['failure'] {
    const own = sessions.find(s => s.columnId === null);
    const last = own
      ? this.events.findLast(
          e => e.sessionId === own.id && FAILURE_EVENTS.includes(e.type),
        )
      : undefined;
    if (last === undefined || last.type === 'moved') return null;
    const {message} = (last.data ?? {}) as {message?: unknown};
    return {
      message: typeof message === 'string' ? message : '',
      at: last.createdAt,
    };
  }

  /**
   * Moves the work item along the transition once nothing refused it, as the
   * real board does: it logs the move in the work item's own session, made
   * if it has none, and a column an agent works sends that agent the
   * column's prompt, in the session the column says: the work item's own,
   * one the column keeps for it, or a new one each time. Its agent's turn
   * isn't run.
   */
  private moveAlong(item: WorkItem, transition: Transition): void {
    const from = this.columns.find(c => c.id === transition.fromColumnId);
    const to = this.columns.find(c => c.id === transition.toColumnId);
    item.columnId = transition.toColumnId;
    const own =
      this.sessions.find(s => s.workItemId === item.id && s.columnId === null)
        ?.id ?? this.addWorkItemSession(item.taskId, item.number).id;
    if (from && to) {
      this.log(own, 'moved', {
        transition: transition.name,
        from: from.name,
        to: to.name,
        colors: {from: from.color, to: to.color},
        by: 'person',
      });
    }
    if (to?.kind === 'agent') {
      this.log(this.columnSession(item, to, own), 'prompt', {
        text: to.prompt,
        source: {column: to.name},
      });
    }
    this.boardChanged(item.taskId);
  }

  /** The session a column's agent works the work item in, made if needed. */
  private columnSession(item: WorkItem, column: Column, own: string): string {
    if (column.session === 'item') return own;
    const kept = this.sessions.findLast(
      s => s.workItemId === item.id && s.columnId === column.id,
    );
    if (column.session === 'column' && kept) return kept.id;
    const task = this.task(item.taskId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId: task.projectId,
      workItemId: item.id,
      columnId: column.id,
      agent: 'claude-code',
      agentSessionId: null,
      ...this.stamps(),
    };
    this.sessions.push(session);
    return session.id;
  }

  private boardChanged(taskId: string): void {
    const watchers = this.boardWatchers.get(taskId);
    if (!watchers || watchers.size === 0) return;
    const items = this.boardItems(taskId);
    for (const emit of watchers) emit(items);
  }

  /**
   * What refuses a move along the transition, as the real board's checks do:
   * its `before` gates and its column's `onLeave` ones, in order, the first
   * that fails refusing it. Checks and the refusal go in the work item's own
   * session. Checks exit as `checkResults` says.
   */
  private refusalOf(item: WorkItem, transition: Transition) {
    const from = this.columns.find(c => c.id === transition.fromColumnId);
    let story: string | null = null;
    const storyId = () =>
      (story ??=
        this.sessions.find(s => s.workItemId === item.id && s.columnId === null)
          ?.id ?? this.addWorkItemSession(item.taskId, item.number).id);
    for (const action of [...transition.before, ...(from?.onLeave ?? [])]) {
      let failure: {
        action: 'run_check' | 'test_cases_passed' | 'questions_answered';
        message: string;
        check?: {
          command: string;
          folder: string;
          exitCode: number | null;
          timedOut: boolean;
          output: string;
        };
      } | null = null;
      if (action.type === 'run_check' && action.command?.trim()) {
        const command = action.command.trim();
        const {exitCode, output} = this.checkResults.get(command) ?? {
          exitCode: 0,
          output: '',
        };
        const check = {
          command,
          folder: this.task(item.taskId).worktreePath ?? '',
          exitCode,
          timedOut: false,
          output,
        };
        this.log(storyId(), 'check_ran', check);
        if (exitCode !== 0) {
          failure = {
            action: 'run_check',
            message: `\`${command}\` failed, with exit code ${exitCode}.`,
            check,
          };
        }
      } else if (action.type === 'test_cases_passed') {
        const open = this.testCases
          .filter(t => t.workItemId === item.id && t.status !== 'passed')
          .sort((a, b) => a.number - b.number);
        if (open.length > 0) {
          failure = {
            action: 'test_cases_passed',
            message: `Not passed yet: ${open.map(c => `T${c.number} (${c.status})`).join(', ')}.`,
          };
        }
      } else if (action.type === 'questions_answered') {
        const open = this.questions
          .filter(q => q.workItemId === item.id && q.answeredAt === null)
          .map(q => q.number);
        if (open.length > 0) {
          failure = {
            action: 'questions_answered',
            message: `Not answered yet: ${open.map(n => `Q${n}`).join(', ')}.`,
          };
        }
      }
      if (failure) {
        const to = this.columns.find(c => c.id === transition.toColumnId);
        this.log(storyId(), 'move_refused', {
          transition: transition.name,
          from: from?.name ?? '',
          to: to?.name ?? '',
          colors: {from: from?.color ?? 'gray', to: to?.color ?? 'gray'},
          action: failure.action,
          message: failure.message,
        });
        return failure;
      }
    }
    return null;
  }

  // Sessions.

  private session(id: string): SessionRecord {
    const session = this.sessions.find(s => s.id === id);
    if (!session) throw new Error(`There is no session "${id}".`);
    return session;
  }

  private statusOf(sessionId: string) {
    return this.status.get(sessionId) ?? {status: 'idle' as const, queued: []};
  }

  /** As the real one: named by the first line of its first message. */
  private chatOf(session: SessionRecord): Chat {
    const first = this.events.find(
      e => e.sessionId === session.id && e.type === 'prompt',
    );
    const text = (first?.data as {text?: unknown} | undefined)?.text;
    const title =
      typeof text === 'string'
        ? (text
            .split('\n')
            .map(line => line.trim())
            .find(line => line !== '') ?? null)
        : null;
    return {...session, ...this.statusOf(session.id), title};
  }

  private chatsOf(projectId: string): Chat[] {
    this.project(projectId);
    return this.sessions
      .filter(s => s.projectId === projectId && s.workItemId === null)
      .map(s => this.chatOf(s));
  }

  private newChat(projectId: string): Chat {
    this.project(projectId);
    const session: SessionRecord = {
      id: this.id('session'),
      projectId,
      workItemId: null,
      columnId: null,
      agent: 'claude-code',
      agentSessionId: null,
      ...this.stamps(),
    };
    this.sessions.push(session);
    return this.chatOf(session);
  }

  private queueTurn(sessionId: string, turn: Turn): void {
    const turns = this.turns.get(sessionId) ?? [];
    turns.push(turn);
    this.turns.set(sessionId, turns);
  }

  /** Saves an event to the session's log and tells its watchers. */
  private log(sessionId: string, type: string, data: unknown): SessionEvent {
    const event = {
      id: this.id('event'),
      sessionId,
      seq: this.events.filter(e => e.sessionId === sessionId).length + 1,
      createdAt: new Date(),
      type,
      data,
    } as SessionEvent;
    this.events.push(event);
    // These end the text streamed so far, as the real log's do.
    if (['message', 'thought', 'stop', 'failed'].includes(type)) {
      this.drafts.delete(sessionId);
    }
    this.emitSession(sessionId, {type: 'event', event});
    // The board shows what refused or failed a move, until a move after it.
    if (FAILURE_EVENTS.includes(type)) {
      const session = this.sessions.find(s => s.id === sessionId);
      const item = this.workItems.find(w => w.id === session?.workItemId);
      if (item) this.boardChanged(item.taskId);
    }
    return event;
  }

  private emitSession(sessionId: string, update: SessionUpdate): void {
    for (const emit of this.sessionWatchers.get(sessionId) ?? []) emit(update);
  }

  private runStep(sessionId: string, step: AgentStep): Promise<void> | void {
    switch (step.type) {
      case 'text': {
        const old = this.drafts.get(sessionId);
        this.drafts.set(sessionId, {
          kind: step.kind,
          text: old?.kind === step.kind ? old.text + step.text : step.text,
          messageId: null,
        });
        this.emitSession(sessionId, {
          type: 'text',
          chunk: {kind: step.kind, text: step.text, messageId: null},
        });
        return;
      }
      case 'message':
      case 'thought':
        this.log(sessionId, step.type, {text: step.text, messageId: null});
        return;
      case 'event':
        this.log(sessionId, step.event, step.data);
        return;
      case 'permission': {
        const {queued} = this.statusOf(sessionId);
        this.log(sessionId, 'permission_asked', {
          toolCallId: step.toolCallId,
          toolCall: {id: step.toolCallId, title: step.title},
        });
        this.setStatus(sessionId, 'waiting', queued);
        return new Promise(resolve => {
          this.permissions.set(`${sessionId}:${step.toolCallId}`, decision => {
            this.permissions.delete(`${sessionId}:${step.toolCallId}`);
            this.log(sessionId, 'permission', {
              toolCallId: step.toolCallId,
              decision,
              request: {},
            });
            this.setStatus(
              sessionId,
              'working',
              this.statusOf(sessionId).queued,
            );
            resolve();
          });
        });
      }
    }
  }

  private async send(input: {
    sessionId: string;
    text: string;
    whenBusy?: 'queue' | 'interrupt' | undefined;
    view?: string | undefined;
  }) {
    const {sessionId, text, view} = input;
    this.session(sessionId);
    const {status, queued} = this.statusOf(sessionId);
    if (status !== 'idle') {
      if (input.whenBusy === 'interrupt') this.stop(sessionId);
      else {
        this.setStatus(sessionId, status, [...queued, text]);
        return 'end_turn' as const;
      }
    }
    // As the real one, the agent hears where the person is only when it changed.
    const told = this.toldViews.get(sessionId);
    const tell = view !== undefined && view !== told;
    if (tell) this.toldViews.set(sessionId, view);
    this.log(
      sessionId,
      'prompt',
      tell ? {text, context: `The person is looking at ${view}.`} : {text},
    );
    this.setStatus(sessionId, 'working');
    const turn = this.turns.get(sessionId)?.shift() ?? {steps: [], held: false};
    for (const step of turn.steps) await this.runStep(sessionId, step);
    if (turn.held) {
      await new Promise<void>(resolve => this.releases.set(sessionId, resolve));
      this.releases.delete(sessionId);
    }
    if (this.statusOf(sessionId).status === 'idle') return 'cancelled' as const;
    this.log(sessionId, 'stop', {stopReason: 'end_turn'});
    this.setStatus(sessionId, 'idle');
    return 'end_turn' as const;
  }

  private stop(sessionId: string): void {
    if (this.statusOf(sessionId).status === 'idle') return;
    this.log(sessionId, 'cancel', {});
    this.log(sessionId, 'stop', {stopReason: 'cancelled'});
    this.setStatus(sessionId, 'idle');
    this.release(sessionId);
  }

  // Ids and times.

  private id(kind: string): string {
    this.ids += 1;
    return `${kind}-${this.ids}`;
  }

  private stamps(): {createdAt: Date; updatedAt: Date} {
    const now = new Date();
    return {createdAt: now, updatedAt: now};
  }
}
