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
  columnSteps,
  NodeNotFoundError,
  OnlyColumnError,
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

/** A node in a few words: its type, and the columns or agents it names. */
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
      return `column_is(${String(c.which)} ${(c.columnIds as unknown[]).map(column).join(' or ')})`;
    case 'task_is':
      return `task_is(${(c.states as string[]).join(' or ')})`;
    case 'agent_is':
      return `agent_is(${(c.agentIds as unknown[]).map(agent).join(' or ')})`;
    case 'send':
      return `send(${agent(c.agentId)})`;
    case 'session_finished':
      return `session_finished(${c.agentId === null ? 'any' : agent(c.agentId)})`;
    default:
      return node.type;
  }
}

/** Each wire of the workflow in a few words, like `task_moved out→ move(Doing)`. */
function wiresOf(workflow: Workflow): string[] {
  const byId = (id: string) => workflow.nodes.find(n => n.id === id);
  const way = (port: string) =>
    workflow.columns.find(c => c.id === port)?.name ?? port;
  return workflow.wires.map(
    w =>
      `${nodeText(workflow, byId(w.fromNodeId))} ${way(w.fromPort)}→ ${nodeText(workflow, byId(w.toNodeId))}`,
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

/** The workflow's columns, left to right. */
const columnsIn = ({columns}: Workflow) =>
  columns.map(c => [c.name, c.category, c.color]);

/** What the workflow tells its agents, in its nodes' order. */
const textsIn = ({nodes}: Workflow) =>
  nodes.flatMap(n =>
    typeof n.config.text === 'string' ? [n.config.text] : [],
  );

describe('the ready-made workflows', () => {
  it('are Default alone, seeded once, while there is no workflow', async () => {
    const {workflowService} = services;

    await workflowService.seedWorkflows();
    await workflowService.seedWorkflows();

    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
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

  it('Default has Build do the work items in In progress until all are done, moves the task to Review, and hands it over in Done', async () => {
    const workflow = await readyMade('Default');

    expect(columnsIn(workflow)).toEqual([
      ['To do', 'unstarted', 'gray'],
      ['In progress', 'started', 'amber'],
      ['Review', 'started', 'blue'],
      ['Done', 'done', 'green'],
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
      'task_moved out→ column_is(to In progress or Done)',
      'column_is(to In progress or Done) In progress→ send(Build)',
      'column_is(to In progress or Done) Done→ send(Build)',
      'session_finished(Build) out→ task_is(idle)',
      'task_is(idle) idle→ column_is(in In progress)',
      'column_is(in In progress) In progress→ work_items_done',
      'work_items_done yes→ move(Review)',
      'work_items_done no→ send(Build)',
      'before_task_moved out→ column_is(to Review or Done)',
      'column_is(to Review or Done) Review→ work_items_done',
      'column_is(to Review or Done) Done→ work_items_done',
      'work_items_done no→ refuse',
    ]);
    const [doItems, handOver, carryOn, ...others] = textsIn(workflow);
    expect(doItems).toBe('Do the work items of {task.key}.');
    expect(carryOn).toBe('Carry on with the rest of the work items.');
    // The project's rules say how to hand it over.
    expect(handOver).toContain("the way the project's rules say");
    expect(others).toEqual([]);
    expect(
      await services.workflowService.problems(workflow.workflow.id),
    ).toEqual([]);
  });

  it('Default does its work in In progress, and lets no unfinished task past it', async () => {
    const workflow = await readyMade('Default');

    expect(
      columnSteps(workflow).map(({column, sends, needsAllDone}) => [
        column.name,
        sends.map(s => s.agent),
        needsAllDone,
      ]),
    ).toEqual([
      ['To do', [], false],
      ['In progress', ['Build'], false],
      ['Review', [], true],
      ['Done', ['Build'], true],
    ]);
  });
});

describe('a new workflow', () => {
  it('has only a To do and a Done column', async () => {
    const {workflowService} = services;

    const mine = await workflowService.createWorkflow(' Mine ');

    expect(mine.name).toBe('Mine');
    const workflow = await workflowService.getWorkflow(mine.id);
    expect(columnsIn(workflow)).toEqual([
      ['To do', 'unstarted', 'gray'],
      ['Done', 'done', 'green'],
    ]);
    const {agents, nodes, wires} = workflow;
    expect([agents, nodes, wires]).toEqual([[], [], []]);
    await expect(workflowService.createWorkflow('  ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );
  });

  it('says what is wrong with it until an event leads to an agent told something', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const [todo] = (await workflowService.getWorkflow(mine.id)).columns;

    expect(
      (await workflowService.problems(mine.id)).map(p => [p.level, p.message]),
    ).toEqual([
      ['error', 'No agent is ever told anything, so nothing happens to tasks.'],
    ]);

    await workflowService.addAgent(mine.id, {name: 'Build'});
    const moved = await workflowService.addNode(mine.id, {
      type: 'task_moved',
      x: 0,
      y: 0,
    });
    const work = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 1,
      y: 0,
      config: {text: 'Do the work items'},
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: moved.id,
      fromPort: 'out',
      toNodeId: work.id,
    });
    expect(await workflowService.problems(mine.id)).toEqual([]);

    // An On before move chain only checks and blocks; a Block only works
    // there, and says why; an action wired after nothing never runs.
    const before = await workflowService.addNode(mine.id, {
      type: 'before_task_moved',
      x: 0,
      y: 1,
    });
    const sendAfter = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 1,
      y: 1,
      config: {text: 'Moving'},
    });
    await expect(
      workflowService.addWire(mine.id, {
        fromNodeId: before.id,
        fromPort: 'out',
        toNodeId: sendAfter.id,
      }),
    ).rejects.toStrictEqual(
      new BadWireError(
        'Send comes after On before move, which can only check and block.',
      ),
    );
    const refuse = await workflowService.addNode(mine.id, {
      type: 'refuse',
      x: 2,
      y: 0,
      config: {reason: ''},
    });
    await expect(
      workflowService.addWire(mine.id, {
        fromNodeId: work.id,
        fromPort: 'out',
        toNodeId: refuse.id,
      }),
    ).rejects.toStrictEqual(
      new BadWireError('Block only works after On before move.'),
    );
    const loose = await workflowService.addNode(mine.id, {
      type: 'move',
      x: 3,
      y: 3,
      config: {columnId: todo?.id},
    });

    expect(
      (await workflowService.problems(mine.id)).map(p => [
        p.level,
        p.message,
        p.nodeId,
      ]),
    ).toEqual([
      ['error', 'Block only works after On before move.', refuse.id],
      [
        'warning',
        "Send isn't wired to anything before it, so it never runs.",
        sendAfter.id,
      ],
      ['warning', 'Block gives no reason.', refuse.id],
      [
        'warning',
        "Block isn't wired to anything before it, so it never runs.",
        refuse.id,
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
      color: 'teal',
    });
    await workflowService.updateColumn(first.id, {
      name: 'Backlog',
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
      ['Backlog', 'started', 'blue', 3],
      ['Shipped', 'started', 'teal', 4],
    ]);
    expect(first).toMatchObject({
      name: 'Checking',
      category: 'started',
      color: 'gray',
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

  it('always has one column for new tasks and one done one: another takes it over, and neither can stop being it or go', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const other = await workflowService.createWorkflow('Other');
    const kinds = async (id = mine.id) =>
      columnsIn(await workflowService.getWorkflow(id)).map(
        ([name, category]) => [name, category],
      );
    const [todo, done] = (await workflowService.getWorkflow(mine.id))
      .columns as [ColumnRecord, ColumnRecord];

    for (const {id, category} of [todo, done]) {
      const only = new OnlyColumnError(category as 'unstarted' | 'done');
      await expect(
        workflowService.updateColumn(id, {category: 'started'}),
      ).rejects.toStrictEqual(only);
      await expect(workflowService.removeColumn(id)).rejects.toStrictEqual(
        only,
      );
    }

    await workflowService.addColumn(mine.id, {
      name: 'Shipped',
      category: 'done',
    });
    const ideas = await workflowService.addColumn(mine.id, {name: 'Ideas'});
    await workflowService.updateColumn(ideas.id, {category: 'unstarted'});

    expect(await kinds()).toEqual([
      ['To do', 'started'],
      ['Done', 'started'],
      ['Shipped', 'done'],
      ['Ideas', 'unstarted'],
    ]);
    expect(await kinds(other.id)).toEqual([
      ['To do', 'unstarted'],
      ['Done', 'done'],
    ]);
    // The ones that were can go now.
    await workflowService.removeColumn(todo.id);
    await workflowService.removeColumn(done.id);
    expect(await kinds()).toEqual([
      ['Shipped', 'done'],
      ['Ideas', 'unstarted'],
    ]);
  });

  it("won't remove a column with tasks in it", async () => {
    const {workflowService} = services;
    const {workflow, columns} = await readyMade('Default');
    await runOn(workflow.id);
    const task = await taskOf('Sessions');
    const [, doing, review] = columns as [
      ColumnRecord,
      ColumnRecord,
      ColumnRecord,
    ];
    await db.tasks.updateTask(task.id, {columnId: review.id});

    await expect(workflowService.removeColumn(review.id)).rejects.toStrictEqual(
      new ColumnInUseError(review.id),
    );
    await workflowService.removeColumn(doing.id);

    expect(
      (await workflowService.columnsOf(projectId)).map(c => c.name),
    ).toEqual(['To do', 'Review', 'Done']);
  });

  it('adds named agents, Claude Code in auto and told every block unless said, and changes and removes them', async () => {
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
      ['Review', null, 'o5', '{tukod}\n\n{project}\n\n{rules}\n\n{task}', null],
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
    const build = await workflowService.addAgent(mine.id, {name: 'Build'});
    await workflowService.addAgent(mine.id, {name: 'Reviewer'});
    const fresh = await workflowService.addNode(mine.id, {
      type: 'clear_session',
      x: 50,
      y: 20,
    });
    await workflowService.updateNode(move.id, {
      x: 40,
      config: {target: 'next'},
    });

    expect([send.kind, send.type, send.config, send.x, send.y]).toEqual([
      'action',
      'send',
      {agentId: null, text: 'Hello'},
      10,
      20,
    ]);
    // Once there are agents, a new one starts with the first.
    expect(fresh.config).toEqual({agentId: build.id});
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
    expect(after.nodes.map(n => n.type)).toEqual([
      'task_moved',
      'move',
      'clear_session',
    ]);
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
      fromPort: 'other',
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
      [condition.id, 'other', send.id],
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
        {fromNodeId: send.id, fromPort: 'yes', toNodeId: refuse.id},
        new BadWireError('Send has no way out called "yes".'),
      ],
      [
        {fromNodeId: refuse.id, fromPort: 'out', toNodeId: send.id},
        new BadWireError('Block has no way out called "out".'),
      ],
      [
        {fromNodeId: condition.id, fromPort: 'out', toNodeId: send.id},
        new BadWireError('Which column? has no way out called "out".'),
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
    ).toEqual(['other']);
    await expect(workflowService.removeWire(wire.id)).rejects.toStrictEqual(
      new WireNotFoundError(wire.id),
    );
  });

  it('refuses a wire, or a setting, the event that starts the chain can’t have, and says which wires can’t be', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    const node = (type: string) =>
      workflowService.addNode(mine.id, {type, x: 0, y: 0});
    const finished = await node('session_finished');
    const where = await node('column_is');
    const by = await node('moved_by');
    const wire = (fromNodeId: string, fromPort: string, toNodeId: string) =>
      workflowService.addWire(mine.id, {fromNodeId, fromPort, toNodeId});
    const move = new BadWireError('Moved by? needs a task move.');

    // Free until an event starts it, and then no event but a move's may.
    const loose = await wire(where.id, 'other', by.id);
    await expect(wire(finished.id, 'out', where.id)).rejects.toStrictEqual(
      move,
    );
    await workflowService.removeWire(loose.id);
    await wire(finished.id, 'out', where.id);
    await expect(wire(where.id, 'other', by.id)).rejects.toStrictEqual(move);

    await expect(
      workflowService.updateNode(where.id, {config: {which: 'to'}}),
    ).rejects.toStrictEqual(
      new BadWireError('Which column? needs a task move.'),
    );
    const {refused, onlyIsIn} = await workflowService.wiring(mine.id);
    const event = 'Nothing is wired into an event: it starts a chain.';
    expect(refused).toEqual([
      {fromNodeId: finished.id, toNodeId: by.id, message: move.message},
      {fromNodeId: where.id, toNodeId: finished.id, message: event},
      {fromNodeId: where.id, toNodeId: by.id, message: move.message},
      {fromNodeId: by.id, toNodeId: finished.id, message: event},
    ]);
    expect(onlyIsIn).toEqual([where.id]);
  });

  it('has a switch by column with every column ticked, its ways out coming and going with the ticks and the columns', async () => {
    const {workflowService} = services;
    const {workflow, columns} = await readyMade('Default');
    const [todo, doing, review, done] = columns as [
      ColumnRecord,
      ColumnRecord,
      ColumnRecord,
      ColumnRecord,
    ];
    const at = {x: 0, y: 0};
    const which = await workflowService.addNode(workflow.id, {
      type: 'column_is',
      ...at,
    });
    const send = await workflowService.addNode(workflow.id, {
      type: 'send',
      ...at,
    });
    const wire = (fromPort: string) =>
      workflowService.addWire(workflow.id, {
        fromNodeId: which.id,
        fromPort,
        toNodeId: send.id,
      });
    const ways = async () =>
      (await workflowService.getWorkflow(workflow.id)).wires
        .filter(w => w.fromNodeId === which.id)
        .map(w => w.fromPort);

    expect(which.config).toEqual({
      columnIds: [todo.id, doing.id, review.id, done.id],
      which: 'in',
    });
    for (const port of [todo.id, doing.id, review.id, 'other']) {
      await wire(port);
    }
    await workflowService.removeColumn(doing.id);
    expect(await ways()).toEqual([todo.id, review.id, 'other']);
    await workflowService.updateNode(which.id, {
      config: {columnIds: [review.id]},
    });
    expect(await ways()).toEqual([review.id, 'other']);

    // A column added later starts unticked.
    const later = await workflowService.addColumn(workflow.id, {name: 'Later'});
    await expect(wire(later.id)).rejects.toBeInstanceOf(BadWireError);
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
   * Doing; Build, and Review, which auto-compacts.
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
    const doing = await workflowService.addColumn(saved.id, {name: 'Doing'});
    const add = (type: string, config: Record<string, unknown>) =>
      workflowService.addNode(saved.id, {type, x: 0, y: 0, config});
    const finished = await add('session_finished', {agentId: build.id});
    const inDoing = await add('column_is', {
      columnIds: [doing.id, todo.id],
      which: 'in',
    });
    const room = await add('column_has_room', {columnId: done.id, max: 2});
    const isReview = await add('agent_is', {agentIds: [review.id, build.id]});
    const send = await add('send', {agentId: review.id, text: 'Review it'});
    const next = await add('move', {
      columnId: doing.id,
      target: 'next',
      fromColumnId: todo.id,
    });
    for (const [from, port, to] of [
      [finished.id, 'out', inDoing.id],
      [inDoing.id, doing.id, room.id],
      [room.id, 'yes', isReview.id],
      [isReview.id, 'no', send.id],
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
      ['To do', 'unstarted', 'gray'],
      ['Done', 'done', 'green'],
      ['Doing', 'started', 'gray'],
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
        columnIds: [config.columnIds ?? []].flat().map(column),
        agentIds: [config.agentIds ?? []].flat().map(agent),
      }));
    };
    expect(names(copy)).toEqual(names(original));
    expect(names(copy).at(-1)).toMatchObject({
      type: 'move',
      columnId: 'Doing',
      fromColumnId: 'To do',
    });
    expect(wiresOf(copy)).toEqual([
      'session_finished(Build) out→ column_is(in Doing or To do)',
      'column_is(in Doing or To do) Doing→ column_has_room',
      'column_has_room yes→ agent_is(Review or Build)',
      'agent_is(Review or Build) no→ send(Review)',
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

    await taskService.deleteTask(task.id);

    expect(await workflowService.boardOf(projectId)).toEqual(before);
  });
});
