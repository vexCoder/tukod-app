import type {AgentTool} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {openDatabase, type Database} from '@tukod/infra-db';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {
  BadWireError,
  ColumnNotFoundError,
  FixedNodeError,
  LastWorkflowError,
  type Workflow,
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

/** The Default workflow whole, as saved now. */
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
  ({id: projectId} = await db.projects.createProject({
    name: 'tukod',
    key: 'TUK',
    path: repo.repo,
    baseBranch: 'dev',
  }));
  await services.workflowService.seedDefaultWorkflow();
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
  it('list the saved workflows, and give one whole with its ids, settings, wires and problems', async () => {
    const whole = await defaultWorkflow();
    const todo = whole.columns[0]!;

    expect(await call('list_workflows', {})).toBe(
      '- Default: used by 0 task(s)',
    );
    const got = JSON.parse(
      (await call('get_workflow', {workflow: 'default'})) as string,
    ) as Record<string, unknown>;

    expect(got).toMatchObject({
      name: 'Default',
      columns: [
        {id: todo.id, name: 'To do', category: 'unstarted', color: 'gray'},
        {name: 'In progress', category: 'started', color: 'amber'},
        {name: 'Done', category: 'done', color: 'green'},
      ],
      agents: [{name: 'Build', agent: 'claude-code', scope: 'item'}],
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
        way: w.fromPort,
        to: w.toNodeId,
      })),
    );
    const types = JSON.parse(
      (await call('list_node_types', {})) as string,
    ) as Array<{
      type: string;
      ways: string[];
      fixed?: boolean;
    }>;
    expect(types.find(t => t.type === 'column_is')?.ways).toEqual([
      'true',
      'false',
    ]);
    expect(types.filter(t => t.fixed).map(t => t.type)).toEqual([
      'start',
      'end',
    ]);
    expect(workflowsTold).toEqual([]);
  });

  it('add, change, move and remove columns and named agents, telling who shows the workflow', async () => {
    const {workflow} = await defaultWorkflow();

    await call('add_column', {
      workflow: 'Default',
      name: 'Review',
      color: 'purple',
      position: 3,
    });
    expect((await defaultWorkflow()).columns.map(c => c.name)).toEqual([
      'To do',
      'In progress',
      'Review',
      'Done',
    ]);
    await call('update_column', {
      workflow: 'Default',
      column: 'review',
      name: 'Code review',
      category: 'started',
      position: 2,
    });
    await call('add_named_agent', {
      workflow: 'Default',
      name: 'Reviewer',
      scope: 'task',
      autoCompact: 400_000,
      instructions: 'You review.',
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
    ]);
    expect(
      after.agents.map(a => [a.name, a.scope, a.model, a.autoCompact]),
    ).toEqual([
      ['Build', 'item', 'opus', null],
      ['Reviewer', 'task', null, 400_000],
    ]);
    await call('remove_named_agent', {
      workflow: 'Default',
      agent_name: 'Reviewer',
    });
    expect((await defaultWorkflow()).agents.map(a => a.name)).toEqual([
      'Build',
    ]);
    expect(workflowsTold).toEqual(Array(6).fill(workflow.id));
    await expect(
      call('remove_column', {workflow: 'Default', column: 'Nowhere'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('Nowhere'));
  });

  it('add nodes with columns and agents named, change and wire them, and remove them; Start stays', async () => {
    const before = await defaultWorkflow();
    const doing = before.columns.find(c => c.name === 'In progress')!;
    const build = before.agents[0]!;
    const start = before.nodes.find(n => n.type === 'start')!;

    const said = (await call('add_node', {
      workflow: 'Default',
      type: 'column_is',
      config: {columnId: 'In progress'},
    })) as string;
    const id = /as (\S+) at/.exec(said)![1]!;
    const send = (await call('add_node', {
      workflow: 'Default',
      type: 'send',
      config: {agentId: 'Build', text: 'Check {item.title}.'},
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
      way: 'true',
      to: sendId,
    });

    let now = await defaultWorkflow();
    expect(now.nodes.find(n => n.id === id)?.config).toEqual({
      columnId: doing.id,
      which: 'to',
    });
    expect(now.nodes.find(n => n.id === sendId)?.config).toEqual({
      agentId: build.id,
      text: 'Check {item.title}.',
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
    ).toEqual([[id, 'true']]);

    await expect(
      call('add_wire', {
        workflow: 'Default',
        from: sendId,
        way: 'true',
        to: id,
      }),
    ).rejects.toBeInstanceOf(BadWireError);
    await call('add_wire', {
      workflow: 'Default',
      from: id,
      way: 'false',
      to: sendId,
    });
    await call('remove_wire', {
      workflow: 'Default',
      from: id,
      way: 'false',
      to: sendId,
    });
    expect(
      (await defaultWorkflow()).wires
        .filter(w => w.toNodeId === sendId)
        .map(w => [w.fromNodeId, w.fromPort]),
    ).toEqual([[id, 'true']]);
    await call('remove_node', {workflow: 'Default', node: id});
    await expect(
      call('remove_node', {workflow: 'Default', node: start.id}),
    ).rejects.toStrictEqual(new FixedNodeError('Start'));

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

  it('save, copy, rename and remove workflows, but not the last one', async () => {
    await call('create_workflow', {name: 'Bug fix'});
    await call('duplicate_workflow', {workflow: 'Default', name: 'Heavy'});
    await call('rename_workflow', {workflow: 'Bug fix', name: ' Hotfix '});
    await call('remove_workflow', {workflow: 'Heavy'});

    const all = await services.workflowService.listWorkflows();
    expect(all.map(w => w.name)).toEqual(['Default', 'Hotfix']);
    expect(workflowsTold).toHaveLength(4);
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
    const start = (await defaultWorkflow()).nodes.find(
      n => n.type === 'start',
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
    await call('update_node', {workflow: 'Default', node: start.id, y: 20});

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
    expect(now.nodes.find(n => n.id === start.id)).toMatchObject({
      x: start.x,
      y: 20,
      config: start.config,
    });
    expect(workflowsTold).toEqual([workflow.id, workflow.id, workflow.id]);
    for (const name of ['add_node', 'update_node']) {
      expect(tools.find(t => t.name === name)?.description).toContain(
        'Keep 260 between columns and 140 between rows',
      );
    }
  });

  it("leave a task's own copy alone: its key names no workflow", async () => {
    const task = await services.taskService.createTask(projectId, {
      type: 'feat',
      title: 'Sessions',
    });

    await expect(
      call('add_column', {workflow: task.key, name: 'Blocked'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError(task.key));
    await expect(
      call('get_workflow', {workflow: task.key}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError(task.key));
    expect(
      (await services.workflowService.listBoardColumns(task.id)).map(
        c => c.name,
      ),
    ).toEqual(['To do', 'In progress', 'Done']);
    expect(workflowsTold).toEqual([]);
  });
});
