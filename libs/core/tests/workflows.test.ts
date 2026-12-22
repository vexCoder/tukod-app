import {join} from 'node:path';
import {
  openDatabase,
  type ColumnRecord,
  type Database,
  type WorkflowNodeRecord,
} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AgentNotFoundError,
  BadWireError,
  BlankAgentNameError,
  BlankColumnNameError,
  BlankWorkflowNameError,
  LastWorkflowError,
  ColumnInUseError,
  ColumnNotFoundError,
  NodeNotFoundError,
  UnknownNodeTypeError,
  WireNotFoundError,
  type Workflow,
  WorkflowInUseError,
  WorkflowNotFoundError,
} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git, a lot of it: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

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
  // What agents' ended turns set off is over before anything closes.
  await services.graphRunner.settle();
  services.stopListening();
  await db.close();
  repo.remove();
});

/** A node in a few words: its type, and the column or agent it names. */
function nodeText(workflow: Workflow, node: WorkflowNodeRecord | undefined) {
  if (!node) return '?';
  const column = (id: unknown) =>
    workflow.columns.find(c => c.id === id)?.name ?? String(id);
  const agent = (id: unknown) =>
    workflow.agents.find(a => a.id === id)?.name ?? String(id);
  const c = node.config;
  switch (node.type) {
    case 'move':
      return `${node.type}(${column(c.columnId)})`;
    case 'column_is':
      return `column_is(${String(c.which)} ${column(c.columnId)})`;
    case 'do_work_items':
      return `do_work_items(${agent(c.agentId)})`;
    case 'send':
      return `send(${c.to === 'column' ? "the column's agent" : agent(c.agentId)})`;
    case 'session_finished':
      return `session_finished(${c.agentId === null ? 'any' : agent(c.agentId)})`;
    default:
      return node.type;
  }
}

/** Each wire of the workflow in a few words, like `task_moved out→ move(Doing)`. */
function wiresOf(workflow: Workflow): string[] {
  const byId = (id: string) => workflow.nodes.find(n => n.id === id);
  return workflow.wires.map(
    w =>
      `${nodeText(workflow, byId(w.fromNodeId))} ${w.fromPort}→ ${nodeText(workflow, byId(w.toNodeId))}`,
  );
}

const taskOf = (title: string) =>
  services.taskService.createTask(projectId, {type: 'feat', title});

/** Puts the project on this workflow. */
const runOn = (workflowId: string) =>
  services.boardService.useWorkflow(projectId, workflowId);

/** A ready-made workflow, seeded and whole. */
async function readyMade(name: string): Promise<Workflow> {
  const {workflowService} = services;
  await workflowService.seedWorkflows();
  const all = await workflowService.listWorkflows();
  return workflowService.getWorkflow(all.find(w => w.name === name)?.id ?? '');
}

/** The workflow's columns, each with the agent that gets its comments. */
const columnsIn = ({columns, agents}: Workflow) =>
  columns.map(c => [
    c.name,
    c.category,
    c.color,
    agents.find(a => a.id === c.agentId)?.name ?? null,
  ]);

/** What the workflow tells its agents, in its nodes' order. */
const textsIn = ({nodes}: Workflow) =>
  nodes.flatMap(n =>
    typeof n.config.text === 'string' ? [n.config.text] : [],
  );

describe('the ready-made workflows', () => {
  it('are Default and Build and review, seeded once, while there is no workflow', async () => {
    const {workflowService} = services;

    await workflowService.seedWorkflows();
    await workflowService.seedWorkflows();

    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
      'Build and review',
    ]);
  });

  it('are not seeded beside a workflow the person made', async () => {
    const {workflowService} = services;
    await workflowService.createWorkflow('Mine');

    await workflowService.seedWorkflows();

    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Mine',
    ]);
  });

  it("Default has Build do the work items in In progress, moves the task to Review, hands it over in Done, and has the column's agent answer comments", async () => {
    const workflow = await readyMade('Default');

    expect(columnsIn(workflow)).toEqual([
      ['To do', 'unstarted', 'gray', 'Build'],
      ['In progress', 'started', 'amber', 'Build'],
      ['Review', 'started', 'blue', 'Build'],
      ['Done', 'done', 'green', 'Build'],
    ]);
    expect(workflow.agents).toMatchObject([
      {
        name: 'Build',
        agent: 'claude-code',
        mode: 'auto',
        model: null,
        effort: null,
        autoCompact: null,
      },
    ]);
    expect(wiresOf(workflow)).toEqual([
      'task_moved out→ column_is(to In progress)',
      'column_is(to In progress) true→ do_work_items(Build)',
      'do_work_items(Build) out→ move(Review)',
      'task_moved out→ column_is(to Done)',
      'column_is(to Done) true→ send(Build)',
      "comment_added out→ send(the column's agent)",
    ]);
    const [doItem, handOver, comment, ...others] = textsIn(workflow);
    expect(doItem).toMatch(
      /^\{project\}\n\n\{rules\}\n\n\{task\}\n\n\{item\}\n\nDo W\{item\.number\}, "\{item\.title\}"/,
    );
    // The project's rules say how to check the work and hand it over.
    expect(doItem).toContain("the way the project's rules say");
    expect(handOver).toContain("the way the project's rules say");
    expect(comment).toContain('{comment}');
    expect(others).toEqual([]);
    expect(
      await services.workflowService.problems(workflow.workflow.id),
    ).toEqual([]);
  });

  it('Build and review has a Reviewer check the work before Review, sending the task back while a work item must change', async () => {
    const workflow = await readyMade('Build and review');

    expect(columnsIn(workflow)).toEqual([
      ['To do', 'unstarted', 'gray', 'Build'],
      ['In progress', 'started', 'amber', 'Build'],
      ['Agent review', 'started', 'purple', 'Reviewer'],
      ['Review', 'started', 'blue', 'Build'],
      ['Done', 'done', 'green', 'Build'],
    ]);
    expect(workflow.agents.map(a => [a.name, a.agent, a.mode])).toEqual([
      ['Build', 'claude-code', 'auto'],
      ['Reviewer', 'claude-code', 'auto'],
    ]);
    expect(wiresOf(workflow)).toEqual([
      'task_moved out→ column_is(to In progress)',
      'column_is(to In progress) true→ do_work_items(Build)',
      'do_work_items(Build) out→ move(Agent review)',
      'task_moved out→ column_is(to Agent review)',
      'column_is(to Agent review) true→ send(Reviewer)',
      'session_finished(Reviewer) out→ column_is(in Agent review)',
      'column_is(in Agent review) true→ work_items_done',
      'work_items_done true→ move(Review)',
      'work_items_done false→ move(In progress)',
      'task_moved out→ column_is(to Done)',
      'column_is(to Done) true→ send(Build)',
      "comment_added out→ send(the column's agent)",
    ]);
    expect(
      await services.workflowService.problems(workflow.workflow.id),
    ).toEqual([]);
  });
});

describe('a new workflow', () => {
  it('has only a To do and a Done column', async () => {
    const {workflowService} = services;

    const mine = await workflowService.createWorkflow(' Mine ');

    expect(mine.name).toBe('Mine');
    const workflow = await workflowService.getWorkflow(mine.id);
    expect(columnsIn(workflow)).toEqual([
      ['To do', 'unstarted', 'gray', null],
      ['Done', 'done', 'green', null],
    ]);
    const {agents, nodes, wires} = workflow;
    expect([agents, nodes, wires]).toEqual([[], [], []]);
    await expect(workflowService.createWorkflow('  ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );
  });

  it('says what is wrong with it until it has a column for new tasks, a done column, and an agent an event leads to', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const [todo, done] = (await workflowService.getWorkflow(mine.id)).columns;
    const [todoId, doneId] = [todo?.id as string, done?.id as string];
    await workflowService.updateColumn(todoId, {category: 'started'});
    await workflowService.updateColumn(doneId, {category: 'started'});

    expect(
      (await workflowService.problems(mine.id)).map(p => [p.level, p.message]),
    ).toEqual([
      ['error', 'No column for new tasks.'],
      ['error', 'No done column.'],
      ['error', 'No agent is ever told anything, so nothing happens to tasks.'],
    ]);

    await workflowService.updateColumn(todoId, {category: 'unstarted'});
    await workflowService.updateColumn(doneId, {category: 'done'});
    const build = await workflowService.addAgent(mine.id, {name: 'Build'});
    const moved = await workflowService.addNode(mine.id, {
      type: 'task_moved',
      x: 0,
      y: 0,
    });
    const work = await workflowService.addNode(mine.id, {
      type: 'do_work_items',
      x: 1,
      y: 0,
      config: {agentId: build.id, text: 'Do W{item.number}'},
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: moved.id,
      fromPort: 'out',
      toNodeId: work.id,
    });
    expect(await workflowService.problems(mine.id)).toEqual([]);

    // A Before task moved chain only checks and refuses; a Refuse only
    // works there; a comment in a column with no agent reaches no one; an
    // action wired after nothing never runs.
    const before = await workflowService.addNode(mine.id, {
      type: 'before_task_moved',
      x: 0,
      y: 1,
    });
    const sendAfter = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 1,
      y: 1,
      config: {agentId: build.id, text: 'Moving'},
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: before.id,
      fromPort: 'out',
      toNodeId: sendAfter.id,
    });
    const refuse = await workflowService.addNode(mine.id, {
      type: 'refuse',
      x: 2,
      y: 0,
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: work.id,
      fromPort: 'out',
      toNodeId: refuse.id,
    });
    await workflowService.updateColumn(todoId, {agentId: build.id});
    const pass = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 2,
      y: 2,
      config: {to: 'column', text: '{comment}'},
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: moved.id,
      fromPort: 'out',
      toNodeId: pass.id,
    });
    const loose = await workflowService.addNode(mine.id, {
      type: 'move',
      x: 3,
      y: 3,
      config: {columnId: todoId},
    });

    expect(
      (await workflowService.problems(mine.id)).map(p => [
        p.level,
        p.message,
        p.nodeId,
      ]),
    ).toEqual([
      [
        'error',
        'Send comes after Before task moved, which can only check and refuse.',
        sendAfter.id,
      ],
      ['error', 'Refuse only works after Before task moved.', refuse.id],
      ['warning', 'Refuse gives no reason.', refuse.id],
      [
        'warning',
        'Send goes to the column\'s agent, and "Done" has none.',
        pass.id,
      ],
      [
        'warning',
        "Move isn't wired to anything before it, so it never runs.",
        loose.id,
      ],
    ]);
  });
});

describe('editing a workflow', () => {
  it('adds columns at the right end, started and gray unless said, and changes and removes them', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');

    const first = await workflowService.addColumn(mine.id, {
      name: ' Checking ',
    });
    const second = await workflowService.addColumn(mine.id, {
      name: 'Shipped',
      category: 'done',
      color: 'teal',
    });
    await workflowService.updateColumn(first.id, {
      name: 'Backlog',
      category: 'unstarted',
      color: 'blue',
    });

    expect(
      (await workflowService.getWorkflow(mine.id)).columns.map(c => [
        c.name,
        c.category,
        c.color,
        c.position,
      ]),
    ).toEqual([
      ['To do', 'unstarted', 'gray', 1],
      ['Done', 'done', 'green', 2],
      ['Backlog', 'unstarted', 'blue', 3],
      ['Shipped', 'done', 'teal', 4],
    ]);
    expect(first).toMatchObject({
      name: 'Checking',
      category: 'started',
      color: 'gray',
      agentId: null,
    });
    await expect(
      workflowService.updateColumn(second.id, {name: ' '}),
    ).rejects.toStrictEqual(new BlankColumnNameError());
    await expect(
      workflowService.addColumn(mine.id, {name: ''}),
    ).rejects.toStrictEqual(new BlankColumnNameError());
    await expect(
      workflowService.addColumn('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));

    await workflowService.removeColumn(second.id);
    expect(
      (await workflowService.getWorkflow(mine.id)).columns.map(c => c.name),
    ).toEqual(['To do', 'Done', 'Backlog']);
    await expect(workflowService.removeColumn(second.id)).rejects.toStrictEqual(
      new ColumnNotFoundError(second.id),
    );
    await expect(
      workflowService.updateColumn('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('nope'));
  });

  it('gives a column one of its own agents to get its comments, until the agent goes', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const other = await workflowService.createWorkflow('Other');
    const build = await workflowService.addAgent(mine.id, {name: 'Build'});
    const review = await workflowService.addAgent(mine.id, {name: 'Reviewer'});
    const theirs = await workflowService.addAgent(other.id, {name: 'Theirs'});

    const checking = await workflowService.addColumn(mine.id, {
      name: 'Checking',
      agentId: review.id,
    });
    const [todo] = (await workflowService.getWorkflow(mine.id)).columns;
    await workflowService.updateColumn(todo?.id as string, {
      agentId: build.id,
    });

    const agentsOfColumns = async () =>
      columnsIn(await workflowService.getWorkflow(mine.id)).map(
        ([name, , , agent]) => [name, agent],
      );
    expect(await agentsOfColumns()).toEqual([
      ['To do', 'Build'],
      ['Done', null],
      ['Checking', 'Reviewer'],
    ]);
    await expect(
      workflowService.updateColumn(checking.id, {agentId: theirs.id}),
    ).rejects.toStrictEqual(new AgentNotFoundError(theirs.id));
    await expect(
      workflowService.addColumn(mine.id, {name: 'x', agentId: theirs.id}),
    ).rejects.toStrictEqual(new AgentNotFoundError(theirs.id));

    await workflowService.updateColumn(todo?.id as string, {agentId: null});
    await workflowService.removeAgent(review.id);

    const {columns} = await workflowService.getWorkflow(mine.id);
    expect(columns.map(c => [c.name, c.agentId])).toEqual([
      ['To do', null],
      ['Done', null],
      ['Checking', null],
    ]);
  });

  it("won't remove a column with tasks in it", async () => {
    const {workflowService} = services;
    const {workflow, columns} = await readyMade('Default');
    await runOn(workflow.id);
    await taskOf('Sessions');
    const [todo, , review] = columns;

    await expect(
      workflowService.removeColumn(todo?.id as string),
    ).rejects.toStrictEqual(new ColumnInUseError(todo?.id as string));
    await workflowService.removeColumn(review?.id as string);

    expect(
      (await workflowService.columnsOf(projectId)).map(c => c.name),
    ).toEqual(['To do', 'In progress', 'Done']);
  });

  it('adds named agents, Claude Code in auto unless said, and changes and removes them', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');

    const build = await workflowService.addAgent(mine.id, {
      name: ' Build ',
      instructions: ' Build it. ',
    });
    const review = await workflowService.addAgent(mine.id, {
      name: 'Review',
      agent: 'codex',
      mode: ' ',
      model: 'o5',
      effort: 'high',
      autoCompact: 'off',
    });

    expect(build).toMatchObject({
      name: 'Build',
      agent: 'claude-code',
      mode: 'auto',
      model: null,
      effort: null,
      instructions: 'Build it.',
      autoCompact: null,
      position: 1,
    });
    expect(review).toMatchObject({
      name: 'Review',
      agent: 'codex',
      mode: null,
      model: 'o5',
      effort: 'high',
      autoCompact: 'off',
      position: 2,
    });

    await workflowService.updateAgent(build.id, {
      mode: 'plan',
      model: 'opus',
      instructions: 'Only plan.',
    });
    await workflowService.updateAgent(review.id, {autoCompact: null});
    expect(
      (await workflowService.getWorkflow(mine.id)).agents.map(a => [
        a.name,
        a.mode,
        a.model,
        a.instructions,
        a.autoCompact,
      ]),
    ).toEqual([
      ['Build', 'plan', 'opus', 'Only plan.', null],
      ['Review', null, 'o5', '', null],
    ]);
    await expect(
      workflowService.addAgent(mine.id, {name: ' '}),
    ).rejects.toStrictEqual(new BlankAgentNameError());
    await expect(
      workflowService.updateAgent(build.id, {name: ''}),
    ).rejects.toStrictEqual(new BlankAgentNameError());

    await workflowService.removeAgent(review.id);
    expect(
      (await workflowService.getWorkflow(mine.id)).agents.map(a => a.name),
    ).toEqual(['Build']);
    await expect(workflowService.removeAgent(review.id)).rejects.toStrictEqual(
      new AgentNotFoundError(review.id),
    );
  });

  it("adds nodes set to their type's defaults and what is given, changes their settings, and removes them with their wires", async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const event = await workflowService.addNode(mine.id, {
      type: 'task_moved',
      x: 0,
      y: 20,
    });

    const send = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 10,
      y: 20,
      config: {text: 'Hello'},
    });
    const move = await workflowService.addNode(mine.id, {
      type: 'move',
      x: 30,
      y: 20,
    });
    await workflowService.updateNode(move.id, {
      x: 40,
      config: {target: 'next'},
    });

    expect([send.kind, send.type, send.config, send.x, send.y]).toEqual([
      'action',
      'send',
      {to: 'agent', agentId: null, text: 'Hello'},
      10,
      20,
    ]);
    const moved = (await workflowService.getWorkflow(mine.id)).nodes.find(
      n => n.id === move.id,
    );
    expect([moved?.config, moved?.x, moved?.y]).toEqual([
      {columnId: null, target: 'next', fromColumnId: null, number: null},
      40,
      20,
    ]);
    await expect(
      workflowService.addNode(mine.id, {type: 'wait', x: 0, y: 0}),
    ).rejects.toStrictEqual(new UnknownNodeTypeError('wait'));
    await expect(
      workflowService.addNode('nope', {type: 'send', x: 0, y: 0}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));

    await workflowService.addWire(mine.id, {
      fromNodeId: event.id,
      fromPort: 'out',
      toNodeId: send.id,
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: send.id,
      fromPort: 'out',
      toNodeId: move.id,
    });
    await workflowService.removeNode(send.id);

    const after = await workflowService.getWorkflow(mine.id);
    expect(after.nodes.map(n => n.type)).toEqual(['task_moved', 'move']);
    expect(after.wires).toEqual([]);
    await expect(workflowService.removeNode(send.id)).rejects.toStrictEqual(
      new NodeNotFoundError(send.id),
    );
    await expect(
      workflowService.updateNode(send.id, {x: 1}),
    ).rejects.toStrictEqual(new NodeNotFoundError(send.id));
  });

  it("wires a node's way out to another node, once, and refuses wires that can't be", async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const other = await workflowService.createWorkflow('Other');
    const node = (type: string, id = mine.id) =>
      workflowService.addNode(id, {type, x: 0, y: 0});
    const event = await node('task_moved');
    const created = await node('task_created');
    const condition = await node('column_is');
    const send = await node('send');
    const refuse = await node('refuse');
    const theirs = await node('send', other.id);

    const wire = await workflowService.addWire(mine.id, {
      fromNodeId: event.id,
      fromPort: 'out',
      toNodeId: condition.id,
    });
    const again = await workflowService.addWire(mine.id, {
      fromNodeId: event.id,
      fromPort: 'out',
      toNodeId: condition.id,
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: condition.id,
      fromPort: 'false',
      toNodeId: send.id,
    });

    expect(again).toEqual(wire);
    expect(
      (await workflowService.getWorkflow(mine.id)).wires.map(w => [
        w.fromNodeId,
        w.fromPort,
        w.toNodeId,
      ]),
    ).toEqual([
      [event.id, 'out', condition.id],
      [condition.id, 'false', send.id],
    ]);
    for (const [input, error] of [
      [
        {fromNodeId: send.id, fromPort: 'out', toNodeId: created.id},
        new BadWireError('Nothing is wired into an event: it starts a chain.'),
      ],
      [
        {fromNodeId: send.id, fromPort: 'out', toNodeId: send.id},
        new BadWireError("A node can't be wired to itself."),
      ],
      [
        {fromNodeId: send.id, fromPort: 'true', toNodeId: refuse.id},
        new BadWireError('Send has no way out called "true".'),
      ],
      [
        {fromNodeId: refuse.id, fromPort: 'out', toNodeId: send.id},
        new BadWireError('Refuse has no way out called "out".'),
      ],
      [
        {fromNodeId: condition.id, fromPort: 'out', toNodeId: send.id},
        new BadWireError('Column is has no way out called "out".'),
      ],
      [
        {fromNodeId: event.id, fromPort: 'out', toNodeId: theirs.id},
        new NodeNotFoundError(theirs.id),
      ],
    ] as const) {
      await expect(
        workflowService.addWire(mine.id, input),
      ).rejects.toStrictEqual(error);
    }

    await workflowService.removeWire(wire.id);
    expect(
      (await workflowService.getWorkflow(mine.id)).wires.map(w => w.fromPort),
    ).toEqual(['false']);
    await expect(workflowService.removeWire(wire.id)).rejects.toStrictEqual(
      new WireNotFoundError(wire.id),
    );
  });

  it('renames and removes a workflow, but never one a project runs on, nor the last one', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');

    await workflowService.renameWorkflow(mine.id, ' Ours ');
    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Ours',
    ]);
    await expect(
      workflowService.renameWorkflow(mine.id, ''),
    ).rejects.toStrictEqual(new BlankWorkflowNameError());
    await expect(workflowService.removeWorkflow(mine.id)).rejects.toStrictEqual(
      new LastWorkflowError(mine.id),
    );

    const other = await workflowService.createWorkflow('Other');
    await runOn(mine.id);
    expect(
      (await workflowService.listWorkflows()).map(w => [w.name, w.usedBy]),
    ).toEqual([
      ['Ours', 1],
      ['Other', 0],
    ]);
    await expect(workflowService.removeWorkflow(mine.id)).rejects.toStrictEqual(
      new WorkflowInUseError(mine.id, 1),
    );

    await runOn(other.id);
    await workflowService.removeWorkflow(mine.id);
    expect((await workflowService.listWorkflows()).map(w => w.id)).toEqual([
      other.id,
    ]);
    await expect(workflowService.removeWorkflow(mine.id)).rejects.toStrictEqual(
      new WorkflowNotFoundError(mine.id),
    );
  });
});

describe('a copy of a workflow', () => {
  /**
   * A workflow whose nodes name its columns and agents: To do, Done and
   * Doing, whose comments Review gets; Build, and Review, which
   * auto-compacts.
   */
  async function namingWorkflow() {
    const {workflowService} = services;
    const saved = await workflowService.createWorkflow('Reviewed');
    const [todo, done] = (await workflowService.getWorkflow(saved.id))
      .columns as [ColumnRecord, ColumnRecord];
    const build = await workflowService.addAgent(saved.id, {name: 'Build'});
    const review = await workflowService.addAgent(saved.id, {
      name: 'Review',
      autoCompact: 300_000,
    });
    const doing = await workflowService.addColumn(saved.id, {
      name: 'Doing',
      agentId: review.id,
    });
    const add = (type: string, config: Record<string, unknown>) =>
      workflowService.addNode(saved.id, {type, x: 0, y: 0, config});
    const finished = await add('session_finished', {agentId: build.id});
    const inDoing = await add('column_is', {columnId: doing.id, which: 'in'});
    const room = await add('column_has_room', {columnId: done.id, max: 2});
    const isReview = await add('agent_is', {agentId: review.id});
    const send = await add('send', {agentId: review.id, text: 'Review it'});
    const next = await add('move', {
      columnId: doing.id,
      target: 'next',
      fromColumnId: todo.id,
    });
    for (const [from, port, to] of [
      [finished.id, 'out', inDoing.id],
      [inDoing.id, 'true', room.id],
      [room.id, 'true', isReview.id],
      [isReview.id, 'false', send.id],
      [send.id, 'out', next.id],
    ] as const) {
      await workflowService.addWire(saved.id, {
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      });
    }
    return saved;
  }

  it("has columns, agents, nodes and wires of its own, naming each other as the original's do", async () => {
    const {workflowService} = services;
    const saved = await namingWorkflow();
    const original = await workflowService.getWorkflow(saved.id);

    const {id} = await workflowService.duplicateWorkflow(saved.id);

    const copy = await workflowService.getWorkflow(id);
    expect(copy.workflow.name).toBe('Reviewed copy');
    expect(id).not.toBe(saved.id);
    expect(columnsIn(copy)).toEqual([
      ['To do', 'unstarted', 'gray', null],
      ['Done', 'done', 'green', null],
      ['Doing', 'started', 'gray', 'Review'],
    ]);
    expect(copy.agents.map(a => a.name)).toEqual(['Build', 'Review']);
    const ids = new Set([
      ...copy.columns.map(c => c.id),
      ...copy.agents.map(a => a.id),
      ...copy.nodes.map(n => n.id),
    ]);
    for (const id of [
      ...original.columns.map(c => c.id),
      ...original.agents.map(a => a.id),
      ...original.nodes.map(n => n.id),
    ]) {
      expect(ids.has(id)).toBe(false);
    }
    // Each node names the copy's column or agent of the same name, and the
    // wires join the copy's own nodes the same way.
    const names = (w: Workflow) => {
      const column = (id: unknown) =>
        w.columns.find(c => c.id === id)?.name ?? null;
      const agent = (id: unknown) =>
        w.agents.find(a => a.id === id)?.name ?? null;
      return w.nodes.map(({type, config}) => ({
        type,
        ...config,
        columnId: column(config.columnId),
        fromColumnId: column(config.fromColumnId),
        agentId: agent(config.agentId),
      }));
    };
    expect(names(copy)).toEqual(names(original));
    expect(names(copy).at(-1)).toMatchObject({
      type: 'move',
      columnId: 'Doing',
      fromColumnId: 'To do',
    });
    expect(wiresOf(copy)).toEqual([
      'session_finished(Build) out→ column_is(in Doing)',
      'column_is(in Doing) true→ column_has_room',
      'column_has_room true→ agent_is',
      'agent_is false→ send(Review)',
      'send(Review) out→ move(Doing)',
    ]);
    expect(copy.agents.map(a => a.autoCompact)).toEqual([null, 300_000]);

    // Changing either leaves the other as it was.
    await workflowService.addColumn(saved.id, {name: 'Later'});
    await workflowService.updateColumn(copy.columns[2]?.id as string, {
      name: 'Building',
    });
    expect(
      (await workflowService.getWorkflow(saved.id)).columns.map(c => c.name),
    ).toEqual(['To do', 'Done', 'Doing', 'Later']);
    expect(
      (await workflowService.getWorkflow(id)).columns.map(c => c.name),
    ).toEqual(['To do', 'Done', 'Building']);
  });
});

describe("a project's workflow", () => {
  it('is the first one for a new project', async () => {
    const {workflowService, projectService} = services;
    const {workflow, columns} = await readyMade('Default');

    const made = await projectService.createProject({
      folder: join(repo.dir, 'new'),
    });

    expect(made.workflowId).toBe(workflow.id);
    expect(await workflowService.columnsOf(made.id)).toEqual(columns);
  });

  it('is used live: its board and its tasks go by the workflow as it is now', async () => {
    const {workflowService} = services;
    expect(await workflowService.boardOf(projectId)).toBeNull();
    const {workflow, columns} = await readyMade('Default');
    await runOn(workflow.id);
    const task = await taskOf('Sessions');
    expect(task.columnId).toBe(columns[0]?.id);

    await workflowService.updateColumn(columns[0]?.id as string, {
      name: 'Ideas',
    });
    const added = await workflowService.addColumn(workflow.id, {
      name: 'Shipped',
      category: 'done',
    });

    expect(await workflowService.boardOf(projectId)).toEqual(
      await workflowService.getWorkflow(workflow.id),
    );
    expect(
      (await workflowService.columnsOf(projectId)).map(c => c.name),
    ).toEqual(['Ideas', 'In progress', 'Review', 'Done', 'Shipped']);
    const {moved} = await services.boardService.moveTask(task.id, 'Shipped');
    expect(moved).toBe(true);
    expect((await services.taskService.getTask(task.id))?.columnId).toBe(
      added.id,
    );
  });

  it('stays when one of its tasks goes', async () => {
    const {workflowService, taskService} = services;
    const {workflow} = await readyMade('Default');
    await runOn(workflow.id);
    const before = await workflowService.boardOf(projectId);
    const task = await taskOf('Sessions');

    await taskService.removeTask(task.id);

    expect(await workflowService.boardOf(projectId)).toEqual(before);
  });
});
