import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it} from 'vite-plus/test';
import {
  BlankColumnNameError,
  BlankWorkflowNameError,
  ColumnInUseError,
  ColumnNotFoundError,
  NoBoardError,
  SameColumnTransitionError,
  TransitionExistsError,
  WorkflowNotFoundError,
} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

let db: Database;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let repo: TestRepo;

beforeEach(async () => {
  repo = makeRepo('tukod-workflows-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {worktreeRoot: repo.worktreeRoot});
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
});

afterEach(async () => {
  await db.close();
  repo.remove();
});

describe('the Default workflow', () => {
  it('is seeded once, while no workflow is saved', async () => {
    const {workflowService} = services;

    const seeded = await workflowService.seedDefaultWorkflow();
    const again = await workflowService.seedDefaultWorkflow();

    expect(seeded).toMatchObject({name: 'Default', taskId: null});
    expect(again).toBeNull();
    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
    ]);
  });

  it("is started by the person, built in the work item's own session, checked, reviewed by a read-only agent in a session of the Review column's, and approved, with no git of its own", async () => {
    const {workflowService} = services;
    const seeded = await workflowService.seedDefaultWorkflow();

    const {columns, transitions} = await workflowService.getWorkflow(
      seeded?.id as string,
    );

    expect(
      columns.map(c => [
        c.name,
        c.kind,
        c.category,
        c.color,
        c.canEdit,
        c.session,
        c.onEnter,
        c.onLeave,
      ]),
    ).toEqual([
      ['Todo', 'manual', 'unstarted', 'gray', false, 'item', [], []],
      ['In progress', 'agent', 'started', 'amber', true, 'item', [], []],
      ['Review', 'agent', 'started', 'indigo', false, 'column', [], []],
      ['Done', 'manual', 'done', 'green', false, 'item', [], []],
    ]);
    expect(columns.map(c => c.prompt)).toEqual([
      '',
      'Do this work item: make the change in your folder, write and run its tests, and mark each of its test cases with set_test_result. When it is done, call finish_work_item with what you did.',
      "Review this work item's change in your folder against its description and test cases. Don't change anything. When you are done, call finish_work_item with what you found.",
      '',
    ]);
    const name = (id: string) => columns.find(c => c.id === id)?.name;
    expect(
      transitions.map(t => ({
        name: t.name,
        from: name(t.fromColumnId),
        to: name(t.toColumnId),
        trigger: t.trigger,
        prompt: t.prompt,
        formLabel: t.formLabel,
        before: t.before,
        after: t.after,
      })),
    ).toEqual([
      {
        name: 'Start',
        from: 'Todo',
        to: 'In progress',
        trigger: 'manual',
        prompt: '',
        formLabel: null,
        before: [],
        after: [],
      },
      {
        name: 'Finish',
        from: 'In progress',
        to: 'Review',
        trigger: 'agent_finished',
        prompt: '',
        formLabel: null,
        before: [{type: 'run_check', command: null}],
        after: [],
      },
      {
        name: 'Approve',
        from: 'Review',
        to: 'Done',
        trigger: 'manual',
        prompt: '',
        formLabel: null,
        before: [],
        after: [{type: 'approve'}],
      },
      {
        name: 'Changes requested',
        from: 'Review',
        to: 'In progress',
        trigger: 'manual',
        prompt: 'Fix what the review found.',
        formLabel: 'What to fix',
        before: [],
        after: [],
      },
    ]);
  });
});

describe("a task's board", () => {
  it('is its own copy of the workflow it picked: changing either leaves the other', async () => {
    const {workflowService, taskService} = services;
    const saved = await workflowService.seedDefaultWorkflow();
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const board = await workflowService.getBoard(task.id);
    const template = await workflowService.getWorkflow(saved?.id as string);

    await workflowService.updateColumn(board?.columns[0]?.id as string, {
      name: 'Backlog',
      color: 'red',
    });
    await workflowService.addColumn(template.workflow.id, {name: 'Shipped'});

    expect(board?.workflow).toMatchObject({name: 'Default', taskId: task.id});
    expect(board?.workflow.id).not.toBe(template.workflow.id);
    expect(
      (await workflowService.getBoard(task.id))?.columns.map(c => [
        c.name,
        c.color,
      ]),
    ).toEqual([
      ['Backlog', 'red'],
      ['In progress', 'amber'],
      ['Review', 'indigo'],
      ['Done', 'green'],
    ]);
    expect(
      (await workflowService.getWorkflow(template.workflow.id)).columns.map(
        c => [c.name, c.color],
      ),
    ).toEqual([
      ['Todo', 'gray'],
      ['In progress', 'amber'],
      ['Review', 'indigo'],
      ['Done', 'green'],
      ['Shipped', 'gray'],
    ]);
    expect(await workflowService.listWorkflows()).toEqual([template.workflow]);
  });

  it('can be saved as a new workflow, which later tasks can pick', async () => {
    const {workflowService, taskService} = services;
    await workflowService.seedDefaultWorkflow();
    const first = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const board = await workflowService.getBoard(first.id);
    await workflowService.removeColumn(board?.columns[2]?.id as string);

    const saved = await workflowService.saveBoardAsWorkflow(
      first.id,
      ' No review ',
    );
    const later = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Boards',
      workflowId: saved.id,
    });

    expect(saved).toMatchObject({name: 'No review', taskId: null});
    const laterBoard = await workflowService.getBoard(later.id);
    expect(laterBoard?.workflow.name).toBe('No review');
    expect(laterBoard?.columns.map(c => c.name)).toEqual([
      'Todo',
      'In progress',
      'Done',
    ]);
    // Review went, with the transitions into and out of it.
    expect(laterBoard?.transitions.map(t => t.name)).toEqual(['Start']);
    await expect(
      workflowService.saveBoardAsWorkflow(first.id, '  '),
    ).rejects.toStrictEqual(new BlankWorkflowNameError());
  });

  it("can't be saved when the task has none, and goes only with its task", async () => {
    const {workflowService, taskService} = services;
    const bare = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Bare',
    });
    await workflowService.seedDefaultWorkflow();
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const board = await workflowService.getBoard(task.id);

    await expect(
      workflowService.saveBoardAsWorkflow(bare.id, 'Copy'),
    ).rejects.toStrictEqual(new NoBoardError(bare.id));
    await expect(
      workflowService.removeWorkflow(board?.workflow.id as string),
    ).rejects.toStrictEqual(
      new WorkflowNotFoundError(board?.workflow.id as string),
    );
    await taskService.removeTask(task.id);
    expect(await workflowService.getBoard(task.id)).toBeNull();
  });
});

describe('editing a workflow', () => {
  it('adds columns at the right end, manual, started and gray unless said', async () => {
    const {workflowService} = services;
    const workflow = await workflowService.createWorkflow(' Bug fix ');

    const triage = await workflowService.addColumn(workflow.id, {
      name: ' Triage ',
    });
    const fix = await workflowService.addColumn(workflow.id, {
      name: 'Fix',
      kind: 'agent',
      color: 'teal',
      canEdit: true,
      x: 300,
      session: 'each_time',
      onEnter: [{type: 'send_prompt', text: 'Fix {task.key}.'}],
    });

    expect(workflow.name).toBe('Bug fix');
    expect(triage).toMatchObject({
      name: 'Triage',
      position: 1,
      kind: 'manual',
      category: 'started',
      color: 'gray',
      prompt: '',
      canEdit: false,
      session: 'item',
      onEnter: [],
      onLeave: [],
    });
    expect(fix).toMatchObject({
      position: 2,
      kind: 'agent',
      color: 'teal',
      canEdit: true,
      x: 300,
      session: 'each_time',
      onEnter: [{type: 'send_prompt', text: 'Fix {task.key}.'}],
    });
    await expect(
      workflowService.addColumn(workflow.id, {name: ' '}),
    ).rejects.toStrictEqual(new BlankColumnNameError());
    await expect(
      workflowService.addColumn('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
  });

  it('adds one-way transitions, named after where they lead unless named, one each way', async () => {
    const {workflowService} = services;
    const workflow = await workflowService.createWorkflow('Bug fix');
    const other = await workflowService.createWorkflow('Other');
    const triage = await workflowService.addColumn(workflow.id, {
      name: 'Triage',
    });
    const fix = await workflowService.addColumn(workflow.id, {name: 'Fix'});
    const elsewhere = await workflowService.addColumn(other.id, {name: 'x'});

    const forth = await workflowService.addTransition(workflow.id, {
      fromColumnId: triage.id,
      toColumnId: fix.id,
    });
    const back = await workflowService.addTransition(workflow.id, {
      fromColumnId: fix.id,
      toColumnId: triage.id,
      name: ' Not a bug ',
      trigger: 'agent_finished',
      formLabel: 'Why',
    });

    expect(forth).toMatchObject({
      name: 'Fix',
      trigger: 'manual',
      prompt: '',
      formLabel: null,
      before: [],
      after: [],
    });
    expect(back).toMatchObject({
      name: 'Not a bug',
      trigger: 'agent_finished',
      formLabel: 'Why',
    });
    await expect(
      workflowService.addTransition(workflow.id, {
        fromColumnId: triage.id,
        toColumnId: fix.id,
      }),
    ).rejects.toStrictEqual(new TransitionExistsError('Triage', 'Fix'));
    await expect(
      workflowService.addTransition(workflow.id, {
        fromColumnId: fix.id,
        toColumnId: fix.id,
      }),
    ).rejects.toStrictEqual(new SameColumnTransitionError());
    await expect(
      workflowService.addTransition(workflow.id, {
        fromColumnId: triage.id,
        toColumnId: elsewhere.id,
      }),
    ).rejects.toStrictEqual(new ColumnNotFoundError(elsewhere.id));
  });

  it('changes and removes transitions, a blank form label being none', async () => {
    const {workflowService} = services;
    const workflow = await workflowService.createWorkflow('Bug fix');
    const triage = await workflowService.addColumn(workflow.id, {
      name: 'Triage',
    });
    const fix = await workflowService.addColumn(workflow.id, {name: 'Fix'});
    const way = await workflowService.addTransition(workflow.id, {
      fromColumnId: triage.id,
      toColumnId: fix.id,
      formLabel: 'Why',
    });

    await workflowService.updateTransition(way.id, {
      name: ' Go ',
      formLabel: '  ',
      after: [{type: 'questions_answered'}],
    });

    const [changed] = (await workflowService.getWorkflow(workflow.id))
      .transitions;
    expect(changed).toMatchObject({
      name: 'Go',
      formLabel: null,
      after: [{type: 'questions_answered'}],
    });
    await workflowService.removeTransition(way.id);
    expect(
      (await workflowService.getWorkflow(workflow.id)).transitions,
    ).toEqual([]);
  });

  it("won't remove a column with work items in it, and takes a column's transitions with it", async () => {
    const {workflowService, taskService, workItemService} = services;
    await workflowService.seedDefaultWorkflow();
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    await workItemService.addWorkItem(task.id, {title: 'Schema'});
    const board = await workflowService.getBoard(task.id);
    const [todo, , review] = board?.columns ?? [];

    await expect(
      workflowService.removeColumn(todo?.id as string),
    ).rejects.toStrictEqual(new ColumnInUseError(todo?.id as string));
    await workflowService.removeColumn(review?.id as string);

    const after = await workflowService.getBoard(task.id);
    expect(after?.columns.map(c => c.name)).toEqual([
      'Todo',
      'In progress',
      'Done',
    ]);
    expect(after?.transitions.map(t => t.name)).toEqual(['Start']);
  });

  it('renames and removes a saved workflow, leaving the boards made from it', async () => {
    const {workflowService, taskService} = services;
    const saved = await workflowService.seedDefaultWorkflow();
    const task = await taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });

    await workflowService.renameWorkflow(saved?.id as string, ' Feature ');
    expect(await workflowService.listWorkflows()).toMatchObject([
      {name: 'Feature'},
    ]);
    await workflowService.removeWorkflow(saved?.id as string);

    expect(await workflowService.listWorkflows()).toEqual([]);
    expect((await workflowService.getBoard(task.id))?.columns).toHaveLength(4);
    await expect(
      workflowService.renameWorkflow('nope', 'x'),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
  });
});
