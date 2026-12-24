import type {AgentTool} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  AgentNotFoundError,
  BadWireError,
  ColumnInUseError,
  ColumnNotFoundError,
  EVENT_TYPES,
  LastWorkflowError,
  OnlyColumnError,
  type Workflow,
  WorkflowInUseError,
  workflowTools,
  WorkflowNotFoundError,
} from '../src/index';
import {makeRepo, type TestRepo} from './repo';
import {servicesFor} from './services';

// Real git: slow on some machines, slower with other test files at once.
vi.setConfig({testTimeout: 60_000, hookTimeout: 60_000});

let db: Database;
let repo: TestRepo;
let services: ReturnType<typeof servicesFor>;
let projectId: string;
let tools: AgentTool[];
/** The workflows the tools said they changed, in order. */
let workflowsTold: string[];

/** Runs a workflow tool the way the agent would, input checked first. */
function call(name: string, input: Record<string, unknown>): Promise<unknown> {
  const tool = tools.find(t => t.name === name);
  if (!tool) throw new Error(`No tool ${name}`);
  return tool.run(tool.input.parse(input));
}

/** The Default workflow whole, as it is now. */
async function defaultWorkflow(): Promise<Workflow> {
  const [saved] = await services.workflowService.listWorkflows();
  return services.workflowService.getWorkflow(saved!.id);
}

beforeEach(async () => {
  repo = makeRepo('tukod-workflow-tools-');
  db = await openDatabase({kind: 'sqlite', path: ':memory:'});
  services = servicesFor(db, {
    agent: new FakeAgent(),
    worktreeRoot: repo.worktreeRoot,
  });
  await services.workflowService.seedWorkflows();
  ({id: projectId} = await services.projectService.addProject({
    folder: repo.repo,
    name: 'tukod',
    key: 'TUK',
    baseBranch: 'dev',
  }));
  tools = workflowTools(services);
  workflowsTold = [];
  services.workflowEvents.watch(id => workflowsTold.push(id));
});

afterEach(async () => {
  services.stopListening();
  await services.agentHost.close();
  await db.close();
  repo.remove();
});

describe("a chat's workflow tools", () => {
  it('list the workflows with how many projects run on each, and give one whole with its ids, settings, wires and problems', async () => {
    const whole = await defaultWorkflow();
    const todo = whole.columns[0]!;

    expect(await call('list_workflows', {})).toBe(
      '- Default: used by 1 project(s)',
    );
    const got = JSON.parse(
      (await call('get_workflow', {workflow: ' default '})) as string,
    ) as Record<string, unknown>;

    expect(got).toMatchObject({
      name: 'Default',
      columns: [
        {id: todo.id, name: 'To do', category: 'unstarted', color: 'gray'},
        {name: 'In progress', category: 'started', color: 'amber'},
        {name: 'Review', category: 'started', color: 'blue'},
        {name: 'Done', category: 'done', color: 'green'},
      ],
      agents: [{name: 'Build', agent: 'claude-code', mode: 'auto'}],
      problems: [],
    });
    expect(got.nodes).toEqual(
      whole.nodes.map(n => ({
        id: n.id,
        type: n.type,
        x: n.x,
        y: n.y,
        config: n.config,
      })),
    );
    expect(got.wires).toEqual(
      whole.wires.map(w => ({
        from: w.fromNodeId,
        way: whole.columns.find(c => c.id === w.fromPort)?.name ?? w.fromPort,
        to: w.toNodeId,
      })),
    );
    const types = JSON.parse(
      (await call('list_node_types', {})) as string,
    ) as Array<{
      type: string;
      kind: string;
      ways: string[];
    }>;
    expect(types.find(t => t.type === 'column_is')?.ways).toEqual(['other']);
    expect(types.find(t => t.type === 'moved_by')?.ways).toEqual(['yes', 'no']);
    expect(types.filter(t => t.kind === 'event').map(t => t.type)).toEqual([
      ...EVENT_TYPES,
    ]);
    expect(workflowsTold).toEqual([]);
  });

  it('add, change, move and remove columns and named agents, telling who shows the workflow', async () => {
    const {workflow} = await defaultWorkflow();

    await call('add_named_agent', {
      workflow: 'Default',
      name: 'Reviewer',
      autoCompact: 400_000,
      instructions: 'You review.',
    });
    await call('add_column', {
      workflow: 'Default',
      name: 'Checking',
      color: 'purple',
      position: 3,
    });
    await call('add_column', {workflow: 'Default', name: 'Later'});
    expect((await defaultWorkflow()).columns.map(c => c.name)).toEqual([
      'To do',
      'In progress',
      'Checking',
      'Review',
      'Done',
      'Later',
    ]);
    await call('update_column', {
      workflow: 'Default',
      column: 'checking',
      name: 'Code review',
      category: 'started',
      position: 2,
    });
    // The new one is Done from now on, and the one that was can go.
    await call('update_column', {
      workflow: 'Default',
      column: 'Later',
      category: 'done',
    });
    await call('update_named_agent', {
      workflow: 'Default',
      agent_name: 'Build',
      model: 'opus',
    });
    await call('remove_column', {workflow: 'Default', column: 'Done'});

    const after = await defaultWorkflow();
    expect(after.columns.map(c => [c.name, c.category, c.color])).toEqual([
      ['To do', 'unstarted', 'gray'],
      ['Code review', 'started', 'purple'],
      ['In progress', 'started', 'amber'],
      ['Review', 'started', 'blue'],
      ['Later', 'done', 'gray'],
    ]);
    expect(after.agents.map(a => [a.name, a.model, a.autoCompact])).toEqual([
      ['Build', 'opus', null],
      ['Reviewer', null, 400_000],
    ]);
    await call('remove_named_agent', {
      workflow: 'Default',
      agent_name: 'Reviewer',
    });
    expect((await defaultWorkflow()).agents.map(a => a.name)).toEqual([
      'Build',
    ]);
    expect(workflowsTold).toEqual(Array(8).fill(workflow.id));
  });

  it('refuse a column or named agent the workflow lacks, to remove a column with tasks in it, and to leave it with no To do or Done, telling no one', async () => {
    const task = await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });
    const {columns} = await defaultWorkflow();
    const review = columns.find(c => c.name === 'Review')!;
    await db.tasks.updateTask(task.id, {columnId: review.id});
    const on = (name: string, input: Record<string, unknown>) =>
      call(name, {workflow: 'Default', ...input});

    await expect(on('remove_column', {column: 'Review'})).rejects.toStrictEqual(
      new ColumnInUseError(review.id),
    );
    await expect(
      on('remove_column', {column: 'Nowhere'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('Nowhere'));
    await expect(on('remove_column', {column: 'To do'})).rejects.toStrictEqual(
      new OnlyColumnError('unstarted'),
    );
    await expect(on('remove_column', {column: 'Done'})).rejects.toStrictEqual(
      new OnlyColumnError('done'),
    );
    await expect(
      on('update_column', {column: 'Done', category: 'started'}),
    ).rejects.toStrictEqual(new OnlyColumnError('done'));
    await expect(
      on('update_named_agent', {agent_name: 'No one', model: 'opus'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('No one'));

    expect((await defaultWorkflow()).columns).toEqual(columns);
    expect(workflowsTold).toEqual([]);
  });

  it('start a named agent on every block, or on what is said, blank too', async () => {
    const add = (name: string, instructions?: string) =>
      call('add_named_agent', {workflow: 'Default', name, instructions});

    await add('Tester');
    await add('Reviewer', '{task}\n\nYou review.');
    await add('Blank', '');

    expect(
      (await defaultWorkflow()).agents
        .slice(1)
        .map(a => [a.name, a.instructions]),
    ).toEqual([
      ['Tester', '{tukod}\n\n{project}\n\n{rules}\n\n{task}'],
      ['Reviewer', '{task}\n\nYou review.'],
      ['Blank', ''],
    ]);
  });

  it('add nodes with columns and agents named, change and wire them, and remove them', async () => {
    const before = await defaultWorkflow();
    const [, doing, review] = before.columns;
    const build = before.agents[0]!;

    const said = (await call('add_node', {
      workflow: 'Default',
      type: 'column_is',
      config: {columnIds: ['in progress', review!.id]},
    })) as string;
    const id = /as (\S+) at/.exec(said)![1]!;
    const send = (await call('add_node', {
      workflow: 'Default',
      type: 'send',
      config: {agentId: 'Build', text: 'Check {task.title}.'},
    })) as string;
    const sendId = /as (\S+) at/.exec(send)![1]!;
    await call('update_node', {
      workflow: 'Default',
      node: id,
      config: {which: 'to'},
    });
    await call('add_wire', {
      workflow: 'Default',
      from: id,
      way: 'in progress',
      to: sendId,
    });

    let now = await defaultWorkflow();
    expect(now.nodes.find(n => n.id === id)?.config).toEqual({
      columnIds: [doing!.id, review!.id],
      which: 'to',
    });
    expect(now.nodes.find(n => n.id === sendId)?.config).toEqual({
      agentId: build.id,
      text: 'Check {task.title}.',
    });
    // Each new one is right of the others.
    const rightmost = Math.max(...before.nodes.map(n => n.x));
    expect(now.nodes.find(n => n.id === sendId)!.x).toBeGreaterThan(
      now.nodes.find(n => n.id === id)!.x,
    );
    expect(now.nodes.find(n => n.id === id)!.x).toBeGreaterThan(rightmost);
    expect(
      now.wires
        .filter(w => w.toNodeId === sendId)
        .map(w => [w.fromNodeId, w.fromPort]),
    ).toEqual([[id, doing!.id]]);

    await expect(
      call('add_wire', {
        workflow: 'Default',
        from: sendId,
        way: 'yes',
        to: id,
      }),
    ).rejects.toBeInstanceOf(BadWireError);
    await call('add_wire', {
      workflow: 'Default',
      from: id,
      way: 'other',
      to: sendId,
    });
    await call('remove_wire', {
      workflow: 'Default',
      from: id,
      way: 'other',
      to: sendId,
    });
    expect(
      (await defaultWorkflow()).wires
        .filter(w => w.toNodeId === sendId)
        .map(w => [w.fromNodeId, w.fromPort]),
    ).toEqual([[id, doing!.id]]);
    // Unticked, its way out goes, and with it the wire.
    await call('update_node', {
      workflow: 'Default',
      node: id,
      config: {columnIds: ['Review']},
    });
    expect(
      (await defaultWorkflow()).wires.some(w => w.toNodeId === sendId),
    ).toBe(false);
    await call('add_wire', {
      workflow: 'Default',
      from: id,
      way: 'Review',
      to: sendId,
    });
    await call('remove_node', {workflow: 'Default', node: id});

    now = await defaultWorkflow();
    expect(now.nodes.some(n => n.id === id)).toBe(false);
    expect(now.wires.some(w => w.toNodeId === sendId)).toBe(false);
    await expect(
      call('add_node', {
        workflow: 'Default',
        type: 'move',
        config: {columnId: 'Nowhere'},
      }),
    ).rejects.toStrictEqual(new ColumnNotFoundError('Nowhere'));
  });

  it('are told why a wire can’t work, as the editor is', async () => {
    const whole = await defaultWorkflow();
    const finished = whole.nodes.find(n => n.type === 'session_finished')!;
    const added = String(
      await call('add_node', {workflow: 'Default', type: 'moved_by'}),
    );

    await expect(
      call('add_wire', {
        workflow: 'Default',
        from: finished.id,
        way: 'out',
        to: added.split(' ')[3],
      }),
    ).rejects.toStrictEqual(new BadWireError('Moved by? needs a task move.'));
    expect((await defaultWorkflow()).wires).toEqual(whole.wires);
  });

  it('name several columns or agents in a check, each by name or id, and refuse one the workflow lacks', async () => {
    await call('add_named_agent', {workflow: 'Default', name: 'Reviewer'});
    const {agents, nodes} = await defaultWorkflow();
    const [build, reviewer] = agents;
    const add = (type: string, config: Record<string, unknown>) =>
      call('add_node', {workflow: 'Default', type, config});

    await add('agent_is', {agentIds: [' reviewer ', build!.id]});
    await add('has_label', {labels: ['Review', 'Build']});
    await expect(
      add('agent_is', {agentIds: ['Build', 'No one']}),
    ).rejects.toStrictEqual(new AgentNotFoundError('No one'));
    await expect(
      add('column_is', {columnIds: ['Review', 'Nowhere']}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('Nowhere'));

    const had = new Set(nodes.map(n => n.id));
    const added = (await defaultWorkflow()).nodes.filter(n => !had.has(n.id));
    expect(added.map(n => [n.type, n.config])).toEqual([
      ['agent_is', {agentIds: [reviewer!.id, build!.id]}],
      // Only settings for columns and agents are taken for their names.
      ['has_label', {labels: ['Review', 'Build']}],
    ]);
  });

  it('start a new Send with the first agent', async () => {
    const {agents} = await defaultWorkflow();

    const said = (await call('add_node', {
      workflow: 'Default',
      type: 'send',
    })) as string;

    const id = /as (\S+) at/.exec(said)![1]!;
    const {nodes} = await defaultWorkflow();
    expect(nodes.find(n => n.id === id)?.config).toEqual({
      agentId: agents[0]!.id,
      text: '',
    });
  });

  it('make, copy, rename and remove workflows, but not one in use nor the last one', async () => {
    await call('create_workflow', {name: 'Bug fix'});
    await call('duplicate_workflow', {workflow: 'Default', name: 'Heavy'});
    await call('rename_workflow', {workflow: 'Bug fix', name: ' Hotfix '});
    await call('remove_workflow', {workflow: 'Heavy'});

    const all = await services.workflowService.listWorkflows();
    expect(all.map(w => w.name)).toEqual(['Default', 'Hotfix']);
    expect(workflowsTold).toHaveLength(4);
    await expect(
      call('remove_workflow', {workflow: 'Default'}),
    ).rejects.toStrictEqual(new WorkflowInUseError(all[0]!.id, 1));
    await call('remove_workflow', {workflow: 'Hotfix'});
    await expect(
      call('remove_workflow', {workflow: 'Default'}),
    ).rejects.toStrictEqual(new LastWorkflowError(all[0]!.id));
    await expect(
      call('rename_workflow', {workflow: 'Nope', name: 'x'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('Nope'));
  });

  it('place a node where they say, and move one, telling the spacing', async () => {
    const {workflow} = await defaultWorkflow();
    const event = (await defaultWorkflow()).nodes.find(
      n => n.type === 'session_finished',
    )!;

    const said = (await call('add_node', {
      workflow: 'Default',
      type: 'move',
      x: 780,
      y: 280,
    })) as string;
    const id = /as (\S+) at/.exec(said)![1]!;
    expect(said).toBe(`Added move as ${id} at 780, 280.`);
    await call('update_node', {workflow: 'Default', node: id, x: 1040});
    await call('update_node', {workflow: 'Default', node: event.id, y: 20});

    const now = await defaultWorkflow();
    const moved = now.nodes.find(n => n.id === id)!;
    expect([moved.x, moved.y]).toEqual([1040, 280]);
    // Moving leaves its settings as they were.
    expect(moved.config).toEqual({
      columnId: null,
      target: 'this',
      fromColumnId: null,
      number: null,
    });
    expect(now.nodes.find(n => n.id === event.id)).toMatchObject({
      x: event.x,
      y: 20,
      config: event.config,
    });
    expect(workflowsTold).toEqual([workflow.id, workflow.id, workflow.id]);
    for (const name of ['add_node', 'update_node']) {
      expect(tools.find(t => t.name === name)?.description).toContain(
        'Keep 260 between columns and 140 between rows',
      );
    }
  });

  it('change the board of the projects that run on the workflow at once', async () => {
    await call('add_column', {workflow: 'Default', name: 'Blocked'});

    expect(
      (await services.workflowService.columnsOf(projectId)).map(c => c.name),
    ).toEqual(['To do', 'In progress', 'Review', 'Done', 'Blocked']);
  });
});
