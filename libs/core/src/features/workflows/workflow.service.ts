import type {
  ColumnChanges,
  ColumnRecord,
  ColumnRepository,
  NewColumn,
  NewTransition,
  TransitionChanges,
  TransitionRecord,
  TransitionRepository,
  WorkflowRecord,
  WorkflowRepository,
  WorkflowShape,
  WorkItemRepository,
} from '@tukod/infra-db';
import {
  BlankColumnNameError,
  BlankWorkflowNameError,
  ColumnInUseError,
  ColumnNotFoundError,
  NoBoardError,
  SameColumnTransitionError,
  TransitionExistsError,
  TransitionNotFoundError,
  WorkflowNotFoundError,
} from './workflow.errors';

export interface WorkflowServiceDeps {
  workflowRepository: WorkflowRepository;
  columnRepository: ColumnRepository;
  transitionRepository: TransitionRepository;
  workItemRepository: WorkItemRepository;
}

/** A workflow whole: its columns left to right, and its transitions. */
export interface Workflow {
  workflow: WorkflowRecord;
  columns: ColumnRecord[];
  transitions: TransitionRecord[];
}

/** A new column. What isn't given is a manual, started column that runs nothing. */
export type ColumnInput = Pick<NewColumn, 'name'> &
  Partial<Omit<NewColumn, 'workflowId' | 'name'>>;

export type ColumnEdit = Omit<ColumnChanges, 'position'>;

/**
 * A new transition, between two of the workflow's columns. What isn't given
 * is a manual transition, named after the column it leads to, that runs
 * nothing.
 */
export type TransitionInput = Pick<
  NewTransition,
  'fromColumnId' | 'toColumnId'
> &
  Partial<Omit<NewTransition, 'workflowId' | 'fromColumnId' | 'toColumnId'>>;

export type TransitionEdit = TransitionChanges;

/**
 * The workflow tukod starts with: work items are started by the person, built
 * and committed by an agent in their own worktree, checked, reviewed by
 * another agent that can't change anything, then merged into the base branch
 * and approved by the person, or sent back with what to fix.
 */
export const DEFAULT_WORKFLOW: WorkflowShape = {
  columns: [
    {
      ref: 'todo',
      name: 'Todo',
      x: 0,
      y: 0,
      kind: 'manual',
      category: 'unstarted',
      prompt: '',
      canEdit: false,
      freshSession: false,
      onEnter: [],
      onLeave: [],
    },
    {
      ref: 'doing',
      name: 'In progress',
      x: 280,
      y: 0,
      kind: 'agent',
      category: 'started',
      prompt:
        "Do this work item: make the change in your folder, write and run its tests, and mark each of its test cases with set_test_result. Commit your work as you go, the way the project's rules say. When it is done, call finish_work_item with what you did.",
      canEdit: true,
      freshSession: false,
      onEnter: [],
      onLeave: [],
    },
    {
      ref: 'review',
      name: 'Review',
      x: 560,
      y: 0,
      kind: 'agent',
      category: 'started',
      prompt:
        "Review this work item's change in your folder against its description and test cases. Don't change anything. When you are done, call finish_work_item with what you found.",
      canEdit: false,
      freshSession: true,
      onEnter: [],
      onLeave: [],
    },
    {
      ref: 'done',
      name: 'Done',
      x: 840,
      y: 0,
      kind: 'manual',
      category: 'done',
      prompt: '',
      canEdit: false,
      freshSession: false,
      onEnter: [],
      onLeave: [],
    },
  ],
  transitions: [
    {
      from: 'todo',
      to: 'doing',
      name: 'Start',
      trigger: 'manual',
      prompt: '',
      formLabel: null,
      before: [],
      after: [
        {
          type: 'create_worktree',
          name: 'tukod/{task.key}-W{item.number}',
          from: '{project.base}',
        },
      ],
    },
    {
      from: 'doing',
      to: 'review',
      name: 'Finish',
      trigger: 'agent_finished',
      prompt: '',
      formLabel: null,
      // No command until one is set for the project's tests.
      before: [
        {type: 'run_check', command: null},
        {type: 'no_uncommitted_changes'},
      ],
      after: [],
    },
    {
      from: 'review',
      to: 'done',
      name: 'Approve',
      trigger: 'manual',
      prompt: '',
      formLabel: null,
      // Merged first, so a conflict keeps it in Review.
      before: [{type: 'merge', into: '{project.base}'}],
      after: [{type: 'approve'}, {type: 'remove_worktree'}],
    },
    {
      from: 'review',
      to: 'doing',
      name: 'Changes requested',
      trigger: 'manual',
      prompt: 'Fix what the review found.',
      formLabel: 'What to fix',
      before: [],
      after: [],
    },
  ],
};

/**
 * Workflows: the saved ones a task can pick, and each task's own board. A
 * task's board is a copy of the workflow it picked, so changing either never
 * changes the other. A board can be saved as a new workflow.
 */
export class WorkflowService {
  private readonly workflowRepository: WorkflowRepository;
  private readonly columnRepository: ColumnRepository;
  private readonly transitionRepository: TransitionRepository;
  private readonly workItemRepository: WorkItemRepository;

  constructor({
    workflowRepository,
    columnRepository,
    transitionRepository,
    workItemRepository,
  }: WorkflowServiceDeps) {
    this.workflowRepository = workflowRepository;
    this.columnRepository = columnRepository;
    this.transitionRepository = transitionRepository;
    this.workItemRepository = workItemRepository;
  }

  /** The saved workflows, oldest first. Boards aren't among them. */
  listWorkflows(): Promise<WorkflowRecord[]> {
    return this.workflowRepository.listWorkflows();
  }

  /** A saved workflow or a board, whole. */
  async getWorkflow(id: string): Promise<Workflow> {
    const workflow = await this.workflowRepository.getWorkflow(id);
    if (workflow === null) throw new WorkflowNotFoundError(id);
    return this.whole(workflow);
  }

  /** The task's board, whole. `null` if it has none. */
  async getBoard(taskId: string): Promise<Workflow | null> {
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    return board === null ? null : this.whole(board);
  }

  /** The task's board's columns, left to right. None if it has no board. */
  async listBoardColumns(taskId: string): Promise<ColumnRecord[]> {
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    if (board === null) return [];
    return this.columnRepository.listColumnsByWorkflow(board.id);
  }

  /** A new saved workflow, with no columns yet. */
  async createWorkflow(name: string): Promise<WorkflowRecord> {
    return this.workflowRepository.createWorkflow({
      name: workflowName(name),
      taskId: null,
    });
  }

  async renameWorkflow(id: string, name: string): Promise<void> {
    const checked = workflowName(name);
    if (!(await this.workflowRepository.updateWorkflow(id, {name: checked}))) {
      throw new WorkflowNotFoundError(id);
    }
  }

  /**
   * Deletes a saved workflow, with its columns and transitions. Boards made
   * from it keep their copies. A board goes only with its task.
   */
  async removeWorkflow(id: string): Promise<void> {
    await this.saved(id);
    await this.workflowRepository.deleteWorkflow(id);
  }

  /** Saves a copy of the task's board as a new workflow. */
  async saveBoardAsWorkflow(
    taskId: string,
    name: string,
  ): Promise<WorkflowRecord> {
    const checked = workflowName(name);
    const board = await this.workflowRepository.getWorkflowByTask(taskId);
    if (board === null) throw new NoBoardError(taskId);
    return this.workflowRepository.copyWorkflow(board.id, {
      name: checked,
      taskId: null,
    });
  }

  /**
   * The saved workflow a new task would get: the one given, or the first one
   * saved. `null` when none is given and none is saved.
   */
  async workflowForNewTask(
    workflowId?: string,
  ): Promise<WorkflowRecord | null> {
    if (workflowId !== undefined) return this.saved(workflowId);
    const [first] = await this.workflowRepository.listWorkflows();
    return first ?? null;
  }

  /** Gives the task its own copy of the saved workflow, as its board. */
  async makeBoard(taskId: string, workflowId: string): Promise<Workflow> {
    const workflow = await this.saved(workflowId);
    const board = await this.workflowRepository.copyWorkflow(workflow.id, {
      name: workflow.name,
      taskId,
    });
    return this.whole(board);
  }

  /** Saves the Default workflow, if no workflow is saved yet. */
  seedDefaultWorkflow(): Promise<WorkflowRecord | null> {
    return this.workflowRepository.seedWorkflow('Default', DEFAULT_WORKFLOW);
  }

  /** Adds a column at the right end of the workflow. */
  async addColumn(
    workflowId: string,
    input: ColumnInput,
  ): Promise<ColumnRecord> {
    const name = columnName(input.name);
    if ((await this.workflowRepository.getWorkflow(workflowId)) === null) {
      throw new WorkflowNotFoundError(workflowId);
    }
    return this.columnRepository.createColumn({
      x: 0,
      y: 0,
      kind: 'manual',
      category: 'started',
      prompt: '',
      canEdit: false,
      freshSession: false,
      onEnter: [],
      onLeave: [],
      ...input,
      workflowId,
      name,
    });
  }

  /** Changes what is given. A name can't be made blank. */
  async updateColumn(columnId: string, edit: ColumnEdit): Promise<void> {
    const changes: ColumnChanges = {
      ...edit,
      ...(edit.name !== undefined && {name: columnName(edit.name)}),
    };
    if (!(await this.columnRepository.updateColumn(columnId, changes))) {
      throw new ColumnNotFoundError(columnId);
    }
  }

  /** Deletes a column and its transitions. One with work items in it stays. */
  async removeColumn(columnId: string): Promise<void> {
    const column = await this.columnRepository.getColumn(columnId);
    if (column === null) throw new ColumnNotFoundError(columnId);
    const workflow = await this.workflowRepository.getWorkflow(
      column.workflowId,
    );
    if (workflow?.taskId) {
      const items = await this.workItemRepository.listWorkItemsByTask(
        workflow.taskId,
      );
      if (items.some(item => item.columnId === columnId)) {
        throw new ColumnInUseError(columnId);
      }
    }
    await this.columnRepository.deleteColumn(columnId);
  }

  /**
   * Adds a one-way transition between two of the workflow's columns. Two
   * columns have at most one each way.
   */
  async addTransition(
    workflowId: string,
    input: TransitionInput,
  ): Promise<TransitionRecord> {
    if (input.fromColumnId === input.toColumnId) {
      throw new SameColumnTransitionError();
    }
    const {columns, transitions} = await this.getWorkflow(workflowId);
    const from = columns.find(c => c.id === input.fromColumnId);
    if (!from) throw new ColumnNotFoundError(input.fromColumnId);
    const to = columns.find(c => c.id === input.toColumnId);
    if (!to) throw new ColumnNotFoundError(input.toColumnId);
    if (
      transitions.some(
        t => t.fromColumnId === from.id && t.toColumnId === to.id,
      )
    ) {
      throw new TransitionExistsError(from.name, to.name);
    }
    return this.transitionRepository.createTransition({
      trigger: 'manual',
      prompt: '',
      formLabel: null,
      before: [],
      after: [],
      ...input,
      name: input.name?.trim() || to.name,
      workflowId,
    });
  }

  /** Changes what is given. A blank name, or form label, is none. */
  async updateTransition(
    transitionId: string,
    edit: TransitionEdit,
  ): Promise<void> {
    const changes: TransitionChanges = {
      ...edit,
      ...(edit.name !== undefined && {name: edit.name.trim()}),
      ...(edit.formLabel !== undefined && {
        formLabel: edit.formLabel?.trim() || null,
      }),
    };
    if (
      !(await this.transitionRepository.updateTransition(transitionId, changes))
    ) {
      throw new TransitionNotFoundError(transitionId);
    }
  }

  async removeTransition(transitionId: string): Promise<void> {
    if (!(await this.transitionRepository.deleteTransition(transitionId))) {
      throw new TransitionNotFoundError(transitionId);
    }
  }

  /** The saved workflow with this id. A board isn't one. */
  private async saved(id: string): Promise<WorkflowRecord> {
    const workflow = await this.workflowRepository.getWorkflow(id);
    if (workflow === null || workflow.taskId !== null) {
      throw new WorkflowNotFoundError(id);
    }
    return workflow;
  }

  private async whole(workflow: WorkflowRecord): Promise<Workflow> {
    return {
      workflow,
      columns: await this.columnRepository.listColumnsByWorkflow(workflow.id),
      transitions: await this.transitionRepository.listTransitionsByWorkflow(
        workflow.id,
      ),
    };
  }
}

function workflowName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new BlankWorkflowNameError();
  return trimmed;
}

function columnName(name: string): string {
  const trimmed = name.trim();
  if (trimmed === '') throw new BlankColumnNameError();
  return trimmed;
}
