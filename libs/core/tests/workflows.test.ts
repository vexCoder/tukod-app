import {
  openDatabase,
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
  ColumnInUseError,
  ColumnNotFoundError,
  FixedNodeError,
  NoBoardError,
  NodeNotFoundError,
  UnknownNodeTypeError,
  WireNotFoundError,
  type Workflow,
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
    case 'start':
    case 'move':
      return `${node.type}(${column(c.columnId)})`;
    case 'column_is':
      return `column_is(${String(c.which)} ${column(c.columnId)})`;
    case 'send':
      return `send(${agent(c.agentId)})`;
    case 'session_finished':
      return `session_finished(${c.agentId === null ? 'any' : agent(c.agentId)})`;
    default:
      return node.type;
  }
}

/** Each wire of the workflow in a few words, like `start(To do) out→ move(Doing)`. */
function wiresOf(workflow: Workflow): string[] {
  const byId = (id: string) => workflow.nodes.find(n => n.id === id);
  return workflow.wires.map(
    w =>
      `${nodeText(workflow, byId(w.fromNodeId))} ${w.fromPort}→ ${nodeText(workflow, byId(w.toNodeId))}`,
  );
}

const taskOf = (title: string, workflowId?: string) =>
  services.taskService.createTask(projectId, {type: 'feat', title, workflowId});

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

  it('is To do, In progress and Done, with Build working on each work item; Start moves it into In progress, where Build does it, its finish moves it to Done, where Build hands it over, and a comment goes to Build', async () => {
    const {workflowService} = services;
    const seeded = await workflowService.seedDefaultWorkflow();

    const workflow = await workflowService.getWorkflow(seeded?.id as string);

    expect(
      workflow.columns.map(c => [c.name, c.category, c.color, c.position]),
    ).toEqual([
      ['To do', 'unstarted', 'gray', 1],
      ['In progress', 'started', 'amber', 2],
      ['Done', 'done', 'green', 3],
    ]);
    expect(workflow.agents).toMatchObject([
      {
        name: 'Build',
        agent: 'claude-code',
        mode: 'auto',
        model: null,
        effort: null,
        scope: 'item',
        forkFromAgentId: null,
      },
    ]);
    expect(wiresOf(workflow)).toEqual([
      'start(To do) out→ move(In progress)',
      'item_moved out→ column_is(to In progress)',
      'column_is(to In progress) true→ send(Build)',
      'session_finished(any) out→ column_is(in In progress)',
      'column_is(in In progress) true→ move(Done)',
      'item_moved out→ column_is(to Done)',
      'column_is(to Done) true→ send(Build)',
      'comment_added out→ send(Build)',
    ]);
    const sends = workflow.nodes
      .filter(n => n.type === 'send')
      .map(n => n.config.text as string);
    expect(sends).toHaveLength(3);
    expect(sends[0]).toMatch(
      /^\{project\}\n\n\{rules\}\n\n\{task\}\n\n\{item\}\n\nDo W\{item\.number\}, "\{item\.title\}": /,
    );
    expect(sends[1]).toMatch(/^W\{item\.number\} is done\. Hand over/);
    expect(sends[2]).toBe('The person commented on W{item.number}: {comment}');
    // Start and End are there, and nothing in it asks the person.
    expect(
      workflow.nodes.filter(n => n.kind === 'event').map(n => n.type),
    ).toEqual([
      'start',
      'item_moved',
      'session_finished',
      'item_moved',
      'comment_added',
      'end',
    ]);
    expect(await workflowService.problems(workflow.workflow.id)).toEqual([]);
  });
});

describe('a new workflow', () => {
  it('has only its Start and End, which are always there, once', async () => {
    const {workflowService} = services;

    const mine = await workflowService.createWorkflow(' Mine ');

    expect(mine).toMatchObject({name: 'Mine', taskId: null});
    const {columns, agents, nodes, wires} = await workflowService.getWorkflow(
      mine.id,
    );
    expect([columns, agents, wires]).toEqual([[], [], []]);
    expect(nodes.map(n => [n.kind, n.type, n.config])).toEqual([
      ['event', 'start', {columnId: null}],
      ['event', 'end', {}],
    ]);
    await expect(
      workflowService.addNode(mine.id, {type: 'start', x: 0, y: 0}),
    ).rejects.toStrictEqual(new FixedNodeError('Start'));
    await expect(
      workflowService.removeNode(nodes[1]?.id as string),
    ).rejects.toStrictEqual(new FixedNodeError('End'));
    await expect(workflowService.createWorkflow('  ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );
  });

  it('says what is wrong with it until it has a column for new work items, a done column, and a Send that something reaches', async () => {
    const {workflowService} = services;
    const mine = await workflowService.createWorkflow('Mine');

    expect(
      (await workflowService.problems(mine.id)).map(p => [p.level, p.message]),
    ).toEqual([
      ['error', 'No column for new work items.'],
      ['error', 'No done column.'],
      [
        'error',
        'No agent is ever sent anything, so nothing happens to work items.',
      ],
    ]);

    const todo = await workflowService.addColumn(mine.id, {
      name: 'To do',
      category: 'unstarted',
    });
    await workflowService.addColumn(mine.id, {name: 'Done', category: 'done'});
    const build = await workflowService.addAgent(mine.id, {name: 'Build'});
    const {nodes} = await workflowService.getWorkflow(mine.id);
    const start = nodes.find(n => n.type === 'start')?.id as string;
    const send = await workflowService.addNode(mine.id, {
      type: 'send',
      x: 1,
      y: 0,
      config: {agentId: build.id, text: 'Do W{item.number}'},
    });
    await workflowService.addWire(mine.id, {
      fromNodeId: start,
      fromPort: 'out',
      toNodeId: send.id,
    });
    expect(await workflowService.problems(mine.id)).toEqual([]);

    // A Before item moved chain only checks and refuses; a Refuse only
    // works there; an action wired after nothing never runs.
    const before = await workflowService.addNode(mine.id, {
      type: 'before_item_moved',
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
      fromNodeId: send.id,
      fromPort: 'out',
      toNodeId: refuse.id,
    });
    const loose = await workflowService.addNode(mine.id, {
      type: 'move',
      x: 3,
      y: 3,
      config: {columnId: todo.id},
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
        'Send comes after Before item moved, which can only check and refuse.',
        sendAfter.id,
      ],
      ['error', 'Refuse only works after Before item moved.', refuse.id],
      ['warning', 'Refuse gives no reason.', refuse.id],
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

    const first = await workflowService.addColumn(mine.id, {name: ' Backlog '});
    const second = await workflowService.addColumn(mine.id, {
      name: 'Done',
      category: 'done',
      color: 'green',
    });
    await workflowService.updateColumn(first.id, {
      name: 'To do',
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
      ['To do', 'unstarted', 'blue', 1],
      ['Done', 'done', 'green', 2],
    ]);
    expect(first).toMatchObject({category: 'started', color: 'gray'});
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
    ).toEqual(['To do']);
    await expect(workflowService.removeColumn(second.id)).rejects.toStrictEqual(
      new ColumnNotFoundError(second.id),
    );
    await expect(
      workflowService.updateColumn('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('nope'));
  });

  it("won't remove a board's column with work items in it", async () => {
    const {workflowService, workItemService} = services;
    await workflowService.seedDefaultWorkflow();
    const task = await taskOf('Sessions');
    await workItemService.addWorkItem(task.id, {title: 'Schema'});
    const board = await workflowService.getBoard(task.id);
    const [todo, , done] = board?.columns ?? [];

    await expect(
      workflowService.removeColumn(todo?.id as string),
    ).rejects.toStrictEqual(new ColumnInUseError(todo?.id as string));
    await workflowService.removeColumn(done?.id as string);

    expect(
      (await workflowService.listBoardColumns(task.id)).map(c => c.name),
    ).toEqual(['To do', 'In progress']);
  });

  it('adds named agents, Claude Code in auto for each work item unless said, and changes and removes them', async () => {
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
      scope: 'task',
      forkFromAgentId: build.id,
    });

    expect(build).toMatchObject({
      name: 'Build',
      agent: 'claude-code',
      mode: 'auto',
      model: null,
      effort: null,
      scope: 'item',
      instructions: 'Build it.',
      forkFromAgentId: null,
      position: 1,
    });
    expect(review).toMatchObject({
      name: 'Review',
      agent: 'codex',
      mode: null,
      model: 'o5',
      effort: 'high',
      scope: 'task',
      forkFromAgentId: build.id,
      position: 2,
    });

    await workflowService.updateAgent(build.id, {
      mode: 'plan',
      model: 'opus',
      scope: 'task',
      instructions: 'Only plan.',
    });
    await workflowService.updateAgent(review.id, {forkFromAgentId: null});
    expect(
      (await workflowService.getWorkflow(mine.id)).agents.map(a => [
        a.name,
        a.mode,
        a.model,
        a.scope,
        a.instructions,
        a.forkFromAgentId,
      ]),
    ).toEqual([
      ['Build', 'plan', 'opus', 'task', 'Only plan.', null],
      ['Review', null, 'o5', 'task', '', null],
    ]);
    await expect(
      workflowService.updateAgent(build.id, {forkFromAgentId: build.id}),
    ).rejects.toStrictEqual(new AgentNotFoundError(build.id));
    await expect(
      workflowService.addAgent(mine.id, {name: 'x', forkFromAgentId: 'nope'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('nope'));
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
    const {nodes} = await workflowService.getWorkflow(mine.id);
    const start = nodes.find(n => n.type === 'start')?.id as string;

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
      {agentId: null, text: 'Hello'},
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
      fromNodeId: start,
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
    expect(after.nodes.map(n => n.type)).toEqual(['start', 'end', 'move']);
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
    const {nodes} = await workflowService.getWorkflow(mine.id);
    const start = nodes.find(n => n.type === 'start')?.id as string;
    const end = nodes.find(n => n.type === 'end')?.id as string;
    const node = (type: string, id = mine.id) =>
      workflowService.addNode(id, {type, x: 0, y: 0});
    const condition = await node('column_is');
    const send = await node('send');
    const refuse = await node('refuse');
    const theirs = await node('send', other.id);

    const wire = await workflowService.addWire(mine.id, {
      fromNodeId: start,
      fromPort: 'out',
      toNodeId: condition.id,
    });
    const again = await workflowService.addWire(mine.id, {
      fromNodeId: start,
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
      [start, 'out', condition.id],
      [condition.id, 'false', send.id],
    ]);
    for (const [input, error] of [
      [
        {fromNodeId: send.id, fromPort: 'out', toNodeId: end},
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
        {fromNodeId: start, fromPort: 'out', toNodeId: theirs.id},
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

  it('renames and removes a saved workflow, leaving the boards made from it', async () => {
    const {workflowService, workItemService} = services;
    const mine = await workflowService.createWorkflow('Mine');
    await workflowService.addColumn(mine.id, {
      name: 'To do',
      category: 'unstarted',
    });
    const task = await taskOf('Sessions', mine.id);
    await workItemService.addWorkItem(task.id, {title: 'Schema'});

    await workflowService.renameWorkflow(mine.id, ' Ours ');
    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Ours',
    ]);
    await expect(
      workflowService.renameWorkflow(mine.id, ''),
    ).rejects.toStrictEqual(new BlankWorkflowNameError());

    await workflowService.removeWorkflow(mine.id);

    expect(await workflowService.listWorkflows()).toEqual([]);
    const board = await workflowService.getBoard(task.id);
    expect(board?.workflow.name).toBe('Mine');
    expect(board?.columns.map(c => c.name)).toEqual(['To do']);
    await expect(workflowService.removeWorkflow(mine.id)).rejects.toStrictEqual(
      new WorkflowNotFoundError(mine.id),
    );
    // A board isn't a saved workflow: it goes only with its task.
    await expect(
      workflowService.removeWorkflow(board?.workflow.id as string),
    ).rejects.toStrictEqual(
      new WorkflowNotFoundError(board?.workflow.id as string),
    );
  });
});

describe("a task's board", () => {
  /**
   * A saved workflow whose nodes name its columns and agents: To do, Doing
   * and Done; Build, and Review, which forks from Build.
   */
  async function namingWorkflow() {
    const {workflowService} = services;
    const saved = await workflowService.createWorkflow('Reviewed');
    const todo = await workflowService.addColumn(saved.id, {
      name: 'To do',
      category: 'unstarted',
    });
    const doing = await workflowService.addColumn(saved.id, {name: 'Doing'});
    const done = await workflowService.addColumn(saved.id, {
      name: 'Done',
      category: 'done',
    });
    const build = await workflowService.addAgent(saved.id, {name: 'Build'});
    const review = await workflowService.addAgent(saved.id, {
      name: 'Review',
      forkFromAgentId: build.id,
    });
    const {nodes} = await workflowService.getWorkflow(saved.id);
    const start = nodes.find(n => n.type === 'start') as WorkflowNodeRecord;
    await workflowService.updateNode(start.id, {config: {columnId: todo.id}});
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

  it("is its own copy of the workflow it picked, its nodes naming the board's own columns and agents", async () => {
    const {workflowService} = services;
    const saved = await namingWorkflow();
    const original = await workflowService.getWorkflow(saved.id);

    const task = await taskOf('Sessions', saved.id);

    const board = (await workflowService.getBoard(task.id)) as Workflow;
    expect(board.workflow).toMatchObject({name: 'Reviewed', taskId: task.id});
    expect(board.workflow.id).not.toBe(saved.id);
    expect(board.columns.map(c => c.name)).toEqual(['To do', 'Doing', 'Done']);
    expect(board.agents.map(a => a.name)).toEqual(['Build', 'Review']);
    const ids = new Set([
      ...board.columns.map(c => c.id),
      ...board.agents.map(a => a.id),
      ...board.nodes.map(n => n.id),
    ]);
    for (const id of [
      ...original.columns.map(c => c.id),
      ...original.agents.map(a => a.id),
      ...original.nodes.map(n => n.id),
    ]) {
      expect(ids.has(id)).toBe(false);
    }
    // Each node names the board's column or agent of the same name, and
    // the wires join the board's own nodes the same way.
    expect(board.nodes.map(n => nodeText(board, n))).toEqual(
      original.nodes.map(n => nodeText(original, n)),
    );
    const names = (w: Workflow, config: Record<string, unknown>) => ({
      ...config,
      ...(typeof config.columnId === 'string' && {
        columnId: w.columns.find(c => c.id === config.columnId)?.name,
      }),
      ...(typeof config.agentId === 'string' && {
        agentId: w.agents.find(a => a.id === config.agentId)?.name,
      }),
    });
    expect(
      board.nodes.map(n => names(board, {...n.config, fromColumnId: null})),
    ).toEqual(
      original.nodes.map(n =>
        names(original, {...n.config, fromColumnId: null}),
      ),
    );
    expect(
      board.nodes
        .filter(n => typeof n.config.columnId === 'string')
        .every(n => board.columns.some(c => c.id === n.config.columnId)),
    ).toBe(true);
    expect(
      board.nodes
        .filter(n => typeof n.config.agentId === 'string')
        .every(n => board.agents.some(a => a.id === n.config.agentId)),
    ).toBe(true);
    expect(wiresOf(board)).toEqual(wiresOf(original));
    expect(
      board.wires.every(
        w =>
          board.nodes.some(n => n.id === w.fromNodeId) &&
          board.nodes.some(n => n.id === w.toNodeId),
      ),
    ).toBe(true);
    expect(board.agents[1]?.forkFromAgentId).toBe(board.agents[0]?.id);

    // Changing either leaves the other as it was.
    await workflowService.addColumn(saved.id, {name: 'Later'});
    await workflowService.updateColumn(board.columns[1]?.id as string, {
      name: 'Building',
    });
    expect(
      (await workflowService.getWorkflow(saved.id)).columns.map(c => c.name),
    ).toEqual(['To do', 'Doing', 'Done', 'Later']);
    expect(
      (await workflowService.listBoardColumns(task.id)).map(c => c.name),
    ).toEqual(['To do', 'Building', 'Done']);
  });

  it('names its own column in a Move that takes the next work item from a column', async () => {
    const {workflowService} = services;
    const saved = await namingWorkflow();

    const task = await taskOf('Sessions', saved.id);

    const board = (await workflowService.getBoard(task.id)) as Workflow;
    const move = board.nodes.find(n => n.type === 'move');
    expect(move?.config.fromColumnId).toBe(
      board.columns.find(c => c.name === 'To do')?.id,
    );
  });

  it('can be saved as a new workflow, which later tasks can pick', async () => {
    const {workflowService} = services;
    const saved = await namingWorkflow();
    const task = await taskOf('Sessions', saved.id);
    const board = (await workflowService.getBoard(task.id)) as Workflow;

    const copy = await workflowService.saveBoardAsWorkflow(task.id, ' Ours ');

    expect(copy).toMatchObject({name: 'Ours', taskId: null});
    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Reviewed',
      'Ours',
    ]);
    const ours = await workflowService.getWorkflow(copy.id);
    expect(wiresOf(ours)).toEqual(wiresOf(board));
    expect(
      ours.nodes
        .filter(n => typeof n.config.columnId === 'string')
        .every(n => ours.columns.some(c => c.id === n.config.columnId)),
    ).toBe(true);
    const later = await taskOf('Later', copy.id);
    expect((await workflowService.getBoard(later.id))?.workflow.name).toBe(
      'Ours',
    );
    await expect(
      workflowService.saveBoardAsWorkflow(task.id, ' '),
    ).rejects.toStrictEqual(new BlankWorkflowNameError());
  });

  it("can't be saved when the task has none, and goes with its task", async () => {
    const {workflowService, taskService} = services;
    const bare = await taskOf('Bare');
    await expect(
      workflowService.saveBoardAsWorkflow(bare.id, 'x'),
    ).rejects.toStrictEqual(new NoBoardError(bare.id));

    await workflowService.seedDefaultWorkflow();
    const task = await taskOf('Sessions');
    const board = await workflowService.getBoard(task.id);
    await taskService.removeTask(task.id);

    expect(await workflowService.getBoard(task.id)).toBeNull();
    await expect(
      workflowService.getWorkflow(board?.workflow.id as string),
    ).rejects.toStrictEqual(
      new WorkflowNotFoundError(board?.workflow.id as string),
    );
    expect((await workflowService.listWorkflows()).map(w => w.name)).toEqual([
      'Default',
    ]);
  });
});
