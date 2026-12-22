import type {
  ColumnCategory,
  ColumnRecord,
  ColumnRepository,
  NodeKind,
  NodePort,
  ProjectRecord,
  ProjectRepository,
  TaskRecord,
  TaskRepository,
  WireRecord,
  WireRepository,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
  WorkflowNodeRecord,
  WorkflowNodeRepository,
  WorkflowRecord,
  WorkflowRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {READY_MADE_WORKFLOWS} from './default-workflow';
import {
  AgentNotFoundError,
  BadWireError,
  BlankAgentNameError,
  BlankColumnNameError,
  BlankWorkflowNameError,
  ColumnInUseError,
  ColumnNotFoundError,
  LastWorkflowError,
  NodeNotFoundError,
  UnknownNodeTypeError,
  WireNotFoundError,
  WorkflowInUseError,
  WorkflowNotFoundError,
} from './workflow.errors';
import {
  problemsOf,
  type Workflow,
  type WorkflowProblem,
  WorkflowService,
} from './workflow.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const workflow = (id: string): WorkflowRecord => ({
  id,
  name: id,
  ...stamped,
});

const column = (
  id: string,
  workflowId: string,
  position: number,
  category: ColumnCategory = 'started',
  agentId: string | null = null,
): ColumnRecord => ({
  id,
  workflowId,
  name: id,
  position,
  category,
  color: 'gray',
  agentId,
  ...stamped,
});

const agent = (
  id: string,
  workflowId: string,
  position: number,
  changes: Partial<WorkflowAgentRecord> = {},
): WorkflowAgentRecord => ({
  id,
  workflowId,
  name: id,
  position,
  agent: 'claude-code',
  mode: 'auto',
  model: null,
  effort: null,
  instructions: '',
  autoCompact: null,
  ...stamped,
  ...changes,
});

const node = (
  id: string,
  kind: NodeKind,
  type: string,
  config: Record<string, unknown> = {},
  workflowId = 'wf1',
): WorkflowNodeRecord => ({
  id,
  workflowId,
  kind,
  type,
  config,
  x: 0,
  y: 0,
  ...stamped,
});

const wire = (
  id: string,
  fromNodeId: string,
  fromPort: NodePort,
  toNodeId: string,
  workflowId = 'wf1',
): WireRecord => ({
  id,
  workflowId,
  fromNodeId,
  fromPort,
  toNodeId,
  ...stamped,
});

/**
 * Mocks that answer the way the real repositories do. `wf1` has columns a
 * and b, agents build and review, and On task moved wired through Column is
 * to a Send, with a Refuse on its own. Projects p1 and p2 run on `wf2`: it
 * has column c, where task t1 is, and agent theirs. Project bare runs on
 * none.
 */
function setup() {
  let workflows = [workflow('wf1'), workflow('wf2')];
  const projects = [
    {id: 'p1', workflowId: 'wf2'},
    {id: 'p2', workflowId: 'wf2'},
    {id: 'bare', workflowId: null},
  ] as ProjectRecord[];
  const tasks = [{id: 't1', columnId: 'c'}] as TaskRecord[];
  let columns = [
    column('a', 'wf1', 1, 'unstarted'),
    column('b', 'wf1', 2),
    column('c', 'wf2', 1),
  ];
  let agents = [
    agent('build', 'wf1', 1),
    agent('review', 'wf1', 2),
    agent('theirs', 'wf2', 1),
  ];
  let nodes = [
    node('moved', 'event', 'task_moved'),
    node('into', 'condition', 'column_is', {columnId: 'b', which: 'to'}),
    node('send', 'action', 'send', {agentId: 'build', text: 'Do it.'}),
    node('refuse', 'action', 'refuse', {reason: ''}),
    node('other', 'event', 'task_moved', {}, 'wf2'),
  ];
  let wires = [
    wire('w-moved', 'moved', 'out', 'into'),
    wire('w-into', 'into', 'true', 'send'),
  ];
  const workflowRepository = {
    createWorkflow: vi
      .fn<WorkflowRepository['createWorkflow']>()
      .mockImplementation(input => {
        const made = {...workflow('wf-new'), ...input};
        workflows.push(made);
        return Promise.resolve(made);
      }),
    getWorkflow: vi
      .fn<WorkflowRepository['getWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(workflows.find(w => w.id === id) ?? null),
      ),
    listWorkflows: vi
      .fn<WorkflowRepository['listWorkflows']>()
      .mockImplementation(() => Promise.resolve([...workflows])),
    updateWorkflow: vi
      .fn<WorkflowRepository['updateWorkflow']>()
      .mockImplementation((id, changes) => {
        const found = workflows.some(w => w.id === id);
        workflows = workflows.map(w => (w.id === id ? {...w, ...changes} : w));
        return Promise.resolve(found);
      }),
    deleteWorkflow: vi
      .fn<WorkflowRepository['deleteWorkflow']>()
      .mockImplementation(id => {
        const found = workflows.some(w => w.id === id);
        workflows = workflows.filter(w => w.id !== id);
        return Promise.resolve(found);
      }),
    copyWorkflow: vi
      .fn<WorkflowRepository['copyWorkflow']>()
      .mockImplementation((_, copy) =>
        Promise.resolve({...workflow('copy'), ...copy}),
      ),
    countProjectsOn: vi
      .fn<WorkflowRepository['countProjectsOn']>()
      .mockImplementation(id =>
        Promise.resolve(projects.filter(p => p.workflowId === id).length),
      ),
    // Like the real one: none are made when there is a workflow.
    seedWorkflows: vi
      .fn<WorkflowRepository['seedWorkflows']>()
      .mockResolvedValue([]),
  };
  const columnRepository = {
    createColumn: vi
      .fn<ColumnRepository['createColumn']>()
      .mockImplementation(input => {
        const made = {...column('new', input.workflowId, 9), ...input};
        columns.push(made);
        return Promise.resolve(made);
      }),
    getColumn: vi
      .fn<ColumnRepository['getColumn']>()
      .mockImplementation(id =>
        Promise.resolve(columns.find(c => c.id === id) ?? null),
      ),
    listColumnsByWorkflow: vi
      .fn<ColumnRepository['listColumnsByWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(columns.filter(c => c.workflowId === id)),
      ),
    updateColumn: vi
      .fn<ColumnRepository['updateColumn']>()
      .mockImplementation(id =>
        Promise.resolve(columns.some(c => c.id === id)),
      ),
    moveColumn: vi
      .fn<ColumnRepository['moveColumn']>()
      .mockImplementation(id =>
        Promise.resolve(columns.some(c => c.id === id)),
      ),
    deleteColumn: vi
      .fn<ColumnRepository['deleteColumn']>()
      .mockImplementation(id => {
        const found = columns.some(c => c.id === id);
        columns = columns.filter(c => c.id !== id);
        return Promise.resolve(found);
      }),
  };
  const workflowAgentRepository = {
    createAgent: vi
      .fn<WorkflowAgentRepository['createAgent']>()
      .mockImplementation(input => {
        const made = {...agent('new', input.workflowId, 9), ...input};
        agents.push(made);
        return Promise.resolve(made);
      }),
    getAgent: vi
      .fn<WorkflowAgentRepository['getAgent']>()
      .mockImplementation(id =>
        Promise.resolve(agents.find(a => a.id === id) ?? null),
      ),
    listAgentsByWorkflow: vi
      .fn<WorkflowAgentRepository['listAgentsByWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(agents.filter(a => a.workflowId === id)),
      ),
    updateAgent: vi
      .fn<WorkflowAgentRepository['updateAgent']>()
      .mockImplementation(id => Promise.resolve(agents.some(a => a.id === id))),
    deleteAgent: vi
      .fn<WorkflowAgentRepository['deleteAgent']>()
      .mockImplementation(id => {
        const found = agents.some(a => a.id === id);
        agents = agents.filter(a => a.id !== id);
        return Promise.resolve(found);
      }),
  };
  const workflowNodeRepository = {
    createNode: vi
      .fn<WorkflowNodeRepository['createNode']>()
      .mockImplementation(input => {
        const made = {...node('n-new', input.kind, input.type), ...input};
        nodes.push(made);
        return Promise.resolve(made);
      }),
    getNode: vi
      .fn<WorkflowNodeRepository['getNode']>()
      .mockImplementation(id =>
        Promise.resolve(nodes.find(n => n.id === id) ?? null),
      ),
    listNodesByWorkflow: vi
      .fn<WorkflowNodeRepository['listNodesByWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(nodes.filter(n => n.workflowId === id)),
      ),
    updateNode: vi
      .fn<WorkflowNodeRepository['updateNode']>()
      .mockImplementation(id => Promise.resolve(nodes.some(n => n.id === id))),
    // Like the real one: its wires go with it.
    deleteNode: vi
      .fn<WorkflowNodeRepository['deleteNode']>()
      .mockImplementation(id => {
        const found = nodes.some(n => n.id === id);
        nodes = nodes.filter(n => n.id !== id);
        wires = wires.filter(w => w.fromNodeId !== id && w.toNodeId !== id);
        return Promise.resolve(found);
      }),
  };
  const wireRepository = {
    createWire: vi
      .fn<WireRepository['createWire']>()
      .mockImplementation(input => {
        const made = {...wire('w-new', '', 'out', ''), ...input};
        wires.push(made);
        return Promise.resolve(made);
      }),
    listWiresByWorkflow: vi
      .fn<WireRepository['listWiresByWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(wires.filter(w => w.workflowId === id)),
      ),
    deleteWire: vi.fn<WireRepository['deleteWire']>().mockImplementation(id => {
      const found = wires.some(w => w.id === id);
      wires = wires.filter(w => w.id !== id);
      return Promise.resolve(found);
    }),
  };
  const projectRepository = {
    getProject: vi
      .fn<ProjectRepository['getProject']>()
      .mockImplementation(id =>
        Promise.resolve(projects.find(p => p.id === id) ?? null),
      ),
  };
  const taskRepository = {
    listTasksByColumn: vi
      .fn<TaskRepository['listTasksByColumn']>()
      .mockImplementation(id =>
        Promise.resolve(tasks.filter(t => t.columnId === id)),
      ),
  };
  // WorkflowService only uses these methods, so only those are mocked.
  const service = new WorkflowService({
    workflowRepository: workflowRepository as unknown as WorkflowRepository,
    columnRepository: columnRepository as unknown as ColumnRepository,
    workflowAgentRepository:
      workflowAgentRepository as unknown as WorkflowAgentRepository,
    workflowNodeRepository:
      workflowNodeRepository as unknown as WorkflowNodeRepository,
    wireRepository: wireRepository as unknown as WireRepository,
    projectRepository: projectRepository as unknown as ProjectRepository,
    taskRepository: taskRepository as unknown as TaskRepository,
  });
  return {
    service,
    workflowRepository,
    columnRepository,
    workflowAgentRepository,
    workflowNodeRepository,
    wireRepository,
    taskRepository,
  };
}

describe('workflows', () => {
  it('lists them all, oldest first, each with how many projects run on it', async () => {
    const {service} = setup();

    expect(await service.listWorkflows()).toEqual([
      {...workflow('wf1'), usedBy: 0},
      {...workflow('wf2'), usedBy: 2},
    ]);
  });

  it('duplicates a workflow under its name and "copy", or the name given, trimmed', async () => {
    const {service, workflowRepository} = setup();

    await service.duplicateWorkflow('wf1');
    await service.duplicateWorkflow('wf1', ' Bugs ');
    await expect(service.duplicateWorkflow('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
    await expect(service.duplicateWorkflow('wf1', ' ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );

    expect(workflowRepository.copyWorkflow.mock.calls).toEqual([
      ['wf1', {name: 'wf1 copy'}],
      ['wf1', {name: 'Bugs'}],
    ]);
  });

  it('gives a workflow whole: its columns, agents, nodes and wires; or refuses one that does not exist', async () => {
    const {service} = setup();

    expect(await service.getWorkflow('wf1')).toEqual({
      workflow: workflow('wf1'),
      columns: [column('a', 'wf1', 1, 'unstarted'), column('b', 'wf1', 2)],
      agents: [agent('build', 'wf1', 1), agent('review', 'wf1', 2)],
      nodes: [
        node('moved', 'event', 'task_moved'),
        node('into', 'condition', 'column_is', {columnId: 'b', which: 'to'}),
        node('send', 'action', 'send', {agentId: 'build', text: 'Do it.'}),
        node('refuse', 'action', 'refuse', {reason: ''}),
      ],
      wires: [
        wire('w-moved', 'moved', 'out', 'into'),
        wire('w-into', 'into', 'true', 'send'),
      ],
    });
    await expect(service.getWorkflow('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });

  it('makes one, its name trimmed, with a To do and a Done column and nothing else', async () => {
    const {
      service,
      workflowRepository,
      columnRepository,
      workflowAgentRepository,
      workflowNodeRepository,
    } = setup();

    const made = await service.createWorkflow(' Bug fix ');

    expect(made).toEqual({...workflow('wf-new'), name: 'Bug fix'});
    expect(workflowRepository.createWorkflow.mock.calls).toEqual([
      [{name: 'Bug fix'}],
    ]);
    expect(columnRepository.createColumn.mock.calls).toEqual([
      [
        {
          workflowId: 'wf-new',
          name: 'To do',
          category: 'unstarted',
          color: 'gray',
          agentId: null,
        },
      ],
      [
        {
          workflowId: 'wf-new',
          name: 'Done',
          category: 'done',
          color: 'green',
          agentId: null,
        },
      ],
    ]);
    expect(workflowAgentRepository.createAgent).not.toHaveBeenCalled();
    expect(workflowNodeRepository.createNode).not.toHaveBeenCalled();
  });

  it('refuses a blank name, and makes nothing', async () => {
    const {service, workflowRepository, columnRepository} = setup();

    await expect(service.createWorkflow(' ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );
    expect(workflowRepository.createWorkflow).not.toHaveBeenCalled();
    expect(columnRepository.createColumn).not.toHaveBeenCalled();
  });

  it('renames one, trimmed, and refuses one that does not exist', async () => {
    const {service, workflowRepository} = setup();

    await service.renameWorkflow('wf1', ' Feature ');

    expect(workflowRepository.updateWorkflow).toHaveBeenCalledWith('wf1', {
      name: 'Feature',
    });
    await expect(service.renameWorkflow('nope', 'x')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });

  it('removes one, but never one a project runs on, nor the last one', async () => {
    const {service, workflowRepository} = setup();

    await expect(service.removeWorkflow('wf2')).rejects.toStrictEqual(
      new WorkflowInUseError('wf2', 2),
    );
    await service.removeWorkflow('wf1');
    await expect(service.removeWorkflow('wf2')).rejects.toStrictEqual(
      new LastWorkflowError('wf2'),
    );
    await expect(service.removeWorkflow('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );

    expect(workflowRepository.deleteWorkflow.mock.calls).toEqual([['wf1']]);
  });

  it('says how many projects to move when one is in use', () => {
    expect(new WorkflowInUseError('wf', 1).message).toBe(
      '1 project runs on this workflow. Put it on another one first.',
    );
    expect(new WorkflowInUseError('wf', 2).message).toBe(
      '2 projects run on this workflow. Put them on another one first.',
    );
  });

  it('seeds the ready-made ones', async () => {
    const {service, workflowRepository} = setup();

    await service.seedWorkflows();

    expect(workflowRepository.seedWorkflows.mock.calls).toEqual([
      [READY_MADE_WORKFLOWS],
    ]);
  });
});

describe("a project's board", () => {
  it('is the workflow it runs on, whole, and its columns', async () => {
    const {service} = setup();

    expect(await service.boardOf('p1')).toEqual({
      workflow: workflow('wf2'),
      columns: [column('c', 'wf2', 1)],
      agents: [agent('theirs', 'wf2', 1)],
      nodes: [node('other', 'event', 'task_moved', {}, 'wf2')],
      wires: [],
    });
    expect(await service.columnsOf('p1')).toEqual([column('c', 'wf2', 1)]);
  });

  it('is nothing for a project on no workflow, or one that does not exist', async () => {
    const {service} = setup();

    for (const id of ['bare', 'nope']) {
      expect(await service.boardOf(id)).toBeNull();
      expect(await service.columnsOf(id)).toEqual([]);
    }
  });

  it('is the first workflow for a new project, or none when there is none', async () => {
    const {service, workflowRepository} = setup();

    expect(await service.workflowForNewProject()).toEqual(workflow('wf1'));
    workflowRepository.listWorkflows.mockResolvedValue([]);
    expect(await service.workflowForNewProject()).toBeNull();
  });
});

describe('columns', () => {
  it('adds a started, gray column no agent answers in unless told otherwise, its name trimmed', async () => {
    const {service, columnRepository} = setup();

    await service.addColumn('wf1', {name: ' Review '});
    await service.addColumn('wf1', {
      name: 'Shipped',
      category: 'done',
      color: 'teal',
      agentId: 'build',
    });

    expect(columnRepository.createColumn.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          name: 'Review',
          category: 'started',
          color: 'gray',
          agentId: null,
        },
      ],
      [
        {
          workflowId: 'wf1',
          name: 'Shipped',
          category: 'done',
          color: 'teal',
          agentId: 'build',
        },
      ],
    ]);
  });

  it('refuses a blank name, or a workflow that does not exist', async () => {
    const {service, columnRepository} = setup();

    await expect(service.addColumn('wf1', {name: ' '})).rejects.toStrictEqual(
      new BlankColumnNameError(),
    );
    await expect(service.addColumn('nope', {name: 'x'})).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
    expect(columnRepository.createColumn).not.toHaveBeenCalled();
  });

  it('changes what is given, the name trimmed, and refuses a blank name or a missing column', async () => {
    const {service, columnRepository} = setup();

    await service.updateColumn('a', {name: ' Todo ', category: 'done'});
    await service.updateColumn('a', {color: 'pink'});
    await expect(service.updateColumn('a', {name: ''})).rejects.toStrictEqual(
      new BlankColumnNameError(),
    );
    await expect(
      service.updateColumn('nope', {color: 'red'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('nope'));

    expect(columnRepository.updateColumn.mock.calls.slice(0, 2)).toEqual([
      ['a', {name: 'Todo', category: 'done'}],
      ['a', {color: 'pink'}],
    ]);
  });

  it("sets which of the workflow's agents gets a column's comments, or none, and refuses any other", async () => {
    const {service, columnRepository} = setup();

    await service.updateColumn('a', {agentId: 'review'});
    await service.updateColumn('a', {agentId: null});
    for (const agentId of ['theirs', 'nope']) {
      await expect(service.updateColumn('a', {agentId})).rejects.toStrictEqual(
        new AgentNotFoundError(agentId),
      );
      await expect(
        service.addColumn('wf1', {name: 'Review', agentId}),
      ).rejects.toStrictEqual(new AgentNotFoundError(agentId));
    }
    await expect(
      service.updateColumn('nope', {agentId: 'build'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('nope'));

    expect(columnRepository.updateColumn.mock.calls).toEqual([
      ['a', {agentId: 'review'}],
      ['a', {agentId: null}],
    ]);
    expect(columnRepository.createColumn).not.toHaveBeenCalled();
  });

  it('moves a column to another place, or refuses a missing one', async () => {
    const {service, columnRepository} = setup();

    await service.moveColumn('b', 1);
    await expect(service.moveColumn('nope', 1)).rejects.toStrictEqual(
      new ColumnNotFoundError('nope'),
    );

    expect(columnRepository.moveColumn.mock.calls).toEqual([
      ['b', 1],
      ['nope', 1],
    ]);
  });

  it('removes a column, but not one with tasks in it, nor one that does not exist', async () => {
    const {service, columnRepository, taskRepository} = setup();

    await service.removeColumn('a');
    await expect(service.removeColumn('c')).rejects.toStrictEqual(
      new ColumnInUseError('c'),
    );
    await expect(service.removeColumn('nope')).rejects.toStrictEqual(
      new ColumnNotFoundError('nope'),
    );

    expect(taskRepository.listTasksByColumn.mock.calls).toEqual([['a'], ['c']]);
    expect(columnRepository.deleteColumn.mock.calls).toEqual([['a']]);
  });
});

describe('named agents', () => {
  it('adds Claude Code in auto, with no role, unless told otherwise', async () => {
    const {service, workflowAgentRepository} = setup();

    await service.addAgent('wf1', {name: ' Build '});
    await service.addAgent('wf1', {
      name: 'Reviewer',
      agent: 'codex',
      mode: ' plan ',
      model: ' opus ',
      effort: 'high',
      instructions: ' Review the diff. ',
      autoCompact: 'off',
    });
    await service.addAgent('wf1', {name: 'Quiet', mode: ' ', model: ''});

    expect(workflowAgentRepository.createAgent.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          name: 'Build',
          agent: 'claude-code',
          mode: 'auto',
          model: null,
          effort: null,
          instructions: '',
          autoCompact: null,
        },
      ],
      [
        {
          workflowId: 'wf1',
          name: 'Reviewer',
          agent: 'codex',
          mode: 'plan',
          model: 'opus',
          effort: 'high',
          instructions: 'Review the diff.',
          autoCompact: 'off',
        },
      ],
      [
        {
          workflowId: 'wf1',
          name: 'Quiet',
          agent: 'claude-code',
          mode: null,
          model: null,
          effort: null,
          instructions: '',
          autoCompact: null,
        },
      ],
    ]);
  });

  it('refuses a blank name, or a workflow that does not exist', async () => {
    const {service, workflowAgentRepository} = setup();

    await expect(service.addAgent('wf1', {name: ' '})).rejects.toStrictEqual(
      new BlankAgentNameError(),
    );
    await expect(service.addAgent('nope', {name: 'x'})).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
    expect(workflowAgentRepository.createAgent).not.toHaveBeenCalled();
  });

  it('changes what is given, trimmed, a blank setting being none', async () => {
    const {service, workflowAgentRepository} = setup();

    await service.updateAgent('review', {name: ' Reviewer ', mode: ' '});
    await service.updateAgent('review', {
      model: ' sonnet ',
      effort: '',
      instructions: ' Look closely. ',
    });
    await service.updateAgent('review', {autoCompact: 'auto'});
    await service.updateAgent('review', {autoCompact: null});

    expect(workflowAgentRepository.updateAgent.mock.calls).toEqual([
      ['review', {name: 'Reviewer', mode: null}],
      [
        'review',
        {
          model: 'sonnet',
          effort: null,
          instructions: 'Look closely.',
        },
      ],
      ['review', {autoCompact: 'auto'}],
      ['review', {autoCompact: null}],
    ]);
  });

  it('refuses a blank name, or an agent that does not exist', async () => {
    const {service, workflowAgentRepository} = setup();

    await expect(
      service.updateAgent('review', {name: ' '}),
    ).rejects.toStrictEqual(new BlankAgentNameError());
    await expect(
      service.updateAgent('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('nope'));
    expect(workflowAgentRepository.updateAgent).not.toHaveBeenCalled();
  });

  it('removes one, and refuses one that does not exist', async () => {
    const {service, workflowAgentRepository} = setup();

    await service.removeAgent('review');
    await expect(service.removeAgent('nope')).rejects.toStrictEqual(
      new AgentNotFoundError('nope'),
    );

    expect(workflowAgentRepository.deleteAgent).toHaveBeenCalledWith('review');
    expect((await service.getWorkflow('wf1')).agents).toEqual([
      agent('build', 'wf1', 1),
    ]);
  });
});

describe('nodes', () => {
  it("adds one of its type's kind, set to the type's defaults and then what is given", async () => {
    const {service, workflowNodeRepository} = setup();

    await service.addNode('wf1', {
      type: 'column_is',
      x: 10,
      y: 20,
      config: {columnId: 'b'},
    });
    await service.addNode('wf1', {type: 'send', x: 30, y: 40});
    await service.addNode('wf1', {type: 'session_finished', x: 0, y: 0});

    expect(workflowNodeRepository.createNode.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          kind: 'condition',
          type: 'column_is',
          config: {columnId: 'b', which: 'in'},
          x: 10,
          y: 20,
        },
      ],
      [
        {
          workflowId: 'wf1',
          kind: 'action',
          type: 'send',
          config: {to: 'agent', agentId: null, text: ''},
          x: 30,
          y: 40,
        },
      ],
      [
        {
          workflowId: 'wf1',
          kind: 'event',
          type: 'session_finished',
          config: {agentId: null},
          x: 0,
          y: 0,
        },
      ],
    ]);
  });

  it('refuses a type there is none of, or a workflow that does not exist', async () => {
    const {service, workflowNodeRepository} = setup();

    await expect(
      service.addNode('wf1', {type: 'ask_you', x: 0, y: 0}),
    ).rejects.toStrictEqual(new UnknownNodeTypeError('ask_you'));
    await expect(
      service.addNode('nope', {type: 'send', x: 0, y: 0}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(workflowNodeRepository.createNode).not.toHaveBeenCalled();
  });

  it('moves one, and lays settings given over the ones it has', async () => {
    const {service, workflowNodeRepository} = setup();

    await service.updateNode('into', {x: 5, y: 6});
    await service.updateNode('into', {config: {which: 'in'}});
    await expect(service.updateNode('nope', {x: 1})).rejects.toStrictEqual(
      new NodeNotFoundError('nope'),
    );

    expect(workflowNodeRepository.updateNode.mock.calls).toEqual([
      ['into', {x: 5, y: 6}],
      ['into', {config: {columnId: 'b', which: 'in'}}],
    ]);
  });

  it('removes one with its wires, and refuses one that does not exist', async () => {
    const {service, workflowNodeRepository} = setup();

    await service.removeNode('into');
    await expect(service.removeNode('nope')).rejects.toStrictEqual(
      new NodeNotFoundError('nope'),
    );

    expect(workflowNodeRepository.deleteNode).toHaveBeenCalledWith('into');
    expect((await service.getWorkflow('wf1')).wires).toEqual([]);
  });
});

describe('wires', () => {
  it("wires a node's way out to another node of the workflow", async () => {
    const {service, wireRepository} = setup();

    const made = await service.addWire('wf1', {
      fromNodeId: 'into',
      fromPort: 'false',
      toNodeId: 'send',
    });
    await service.addWire('wf1', {
      fromNodeId: 'moved',
      fromPort: 'out',
      toNodeId: 'send',
    });

    expect(made).toMatchObject({
      workflowId: 'wf1',
      fromNodeId: 'into',
      fromPort: 'false',
      toNodeId: 'send',
    });
    expect(wireRepository.createWire.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          fromNodeId: 'into',
          fromPort: 'false',
          toNodeId: 'send',
        },
      ],
      [
        {
          workflowId: 'wf1',
          fromNodeId: 'moved',
          fromPort: 'out',
          toNodeId: 'send',
        },
      ],
    ]);
  });

  it('gives back the wire that is there already, making no second one', async () => {
    const {service, wireRepository} = setup();

    expect(
      await service.addWire('wf1', {
        fromNodeId: 'into',
        fromPort: 'true',
        toNodeId: 'send',
      }),
    ).toEqual(wire('w-into', 'into', 'true', 'send'));
    expect(wireRepository.createWire).not.toHaveBeenCalled();
  });

  it('refuses a wire into an event, from a way out its node lacks, or from a node to itself', async () => {
    const {service, wireRepository} = setup();
    const add = (fromNodeId: string, fromPort: NodePort, toNodeId: string) =>
      service.addWire('wf1', {fromNodeId, fromPort, toNodeId});

    await expect(add('into', 'true', 'moved')).rejects.toStrictEqual(
      new BadWireError('Nothing is wired into an event: it starts a chain.'),
    );
    await expect(add('moved', 'true', 'into')).rejects.toStrictEqual(
      new BadWireError('On task moved has no way out called "true".'),
    );
    await expect(add('into', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError('Column is has no way out called "out".'),
    );
    await expect(add('refuse', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError('Refuse has no way out called "out".'),
    );
    await expect(add('send', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError("A node can't be wired to itself."),
    );
    expect(wireRepository.createWire).not.toHaveBeenCalled();
  });

  it("refuses a node the workflow doesn't have, or a workflow that does not exist", async () => {
    const {service, wireRepository} = setup();

    await expect(
      service.addWire('wf1', {
        fromNodeId: 'other',
        fromPort: 'out',
        toNodeId: 'send',
      }),
    ).rejects.toStrictEqual(new NodeNotFoundError('other'));
    await expect(
      service.addWire('wf1', {
        fromNodeId: 'moved',
        fromPort: 'out',
        toNodeId: 'nope',
      }),
    ).rejects.toStrictEqual(new NodeNotFoundError('nope'));
    await expect(
      service.addWire('nope', {
        fromNodeId: 'moved',
        fromPort: 'out',
        toNodeId: 'send',
      }),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(wireRepository.createWire).not.toHaveBeenCalled();
  });

  it('removes one, and refuses one that does not exist', async () => {
    const {service, wireRepository} = setup();

    await service.removeWire('w-into');
    await expect(service.removeWire('nope')).rejects.toStrictEqual(
      new WireNotFoundError('nope'),
    );

    expect(wireRepository.deleteWire).toHaveBeenCalledWith('w-into');
    expect((await service.getWorkflow('wf1')).wires).toEqual([
      wire('w-moved', 'moved', 'out', 'into'),
    ]);
  });
});

/**
 * The smallest workflow that works: To do and Done, and Build sent
 * something when a task moves into Done.
 */
function working(): Workflow {
  return {
    workflow: workflow('wf'),
    columns: [
      column('todo', 'wf', 1, 'unstarted'),
      column('done', 'wf', 2, 'done'),
    ],
    agents: [agent('build', 'wf', 1)],
    nodes: [
      node('moved', 'event', 'task_moved'),
      node('into', 'condition', 'column_is', {columnId: 'done', which: 'to'}),
      node('send', 'action', 'send', {agentId: 'build', text: 'Hand it over.'}),
    ],
    wires: [
      wire('w1', 'moved', 'out', 'into'),
      wire('w2', 'into', 'true', 'send'),
    ],
  };
}

/** `working()` with these nodes added, each wired after On task moved. */
function withNodes(...added: WorkflowNodeRecord[]): Workflow {
  const base = working();
  return {
    ...base,
    nodes: [...base.nodes, ...added],
    wires: [
      ...base.wires,
      ...added.map(n => wire(`w-${n.id}`, 'moved', 'out', n.id)),
    ],
  };
}

const problem = (
  level: WorkflowProblem['level'],
  message: string,
  fix: string,
  nodeId?: string,
): WorkflowProblem => ({
  level,
  message,
  fix,
  ...(nodeId !== undefined && {nodeId}),
});

describe('problemsOf', () => {
  it('finds none in a workflow that works', () => {
    expect(problemsOf(working())).toEqual([]);
  });

  it('needs a column new tasks land in, and a done column', () => {
    const base = working();

    expect(
      problemsOf({
        ...base,
        columns: [column('todo', 'wf', 1), column('done', 'wf', 2)],
      }),
    ).toEqual([
      problem(
        'error',
        'No column for new tasks.',
        'Mark a column "Not started": new tasks land in the first one.',
      ),
      problem(
        'error',
        'No done column.',
        'Mark a column "Done", so tasks can finish.',
      ),
    ]);
  });

  it('needs a Send or a Do work items that an event other than Before task moved reaches', () => {
    const base = working();
    const unwired = {...base, wires: [wire('w1', 'moved', 'out', 'into')]};

    expect(problemsOf(unwired)).toEqual([
      problem(
        'error',
        'No agent is ever told anything, so nothing happens to tasks.',
        'Wire an event, like On task moved, through to Do work items.',
      ),
      problem(
        'warning',
        "Send isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'send',
      ),
    ]);
  });

  it('counts a Do work items an event reaches, with no Send', () => {
    const base = working();
    const doing: Workflow = {
      ...base,
      nodes: base.nodes.map(n =>
        n.id === 'send'
          ? node('send', 'action', 'do_work_items', {
              agentId: 'build',
              text: 'Do it.',
            })
          : n,
      ),
    };

    expect(problemsOf(doing)).toEqual([]);
  });

  it('counts a Send reached through a loop, or a condition false', () => {
    const base = working();
    const looped: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('again', 'condition', 'task_is', {state: 'idle'}),
      ],
      wires: [
        wire('w1', 'moved', 'out', 'into'),
        wire('w2', 'into', 'false', 'again'),
        wire('w3', 'again', 'true', 'into'),
        wire('w4', 'again', 'false', 'send'),
      ],
    };

    expect(problemsOf(looped)).toEqual([]);
  });

  it('names a node of a type there is none of', () => {
    expect(problemsOf(withNodes(node('old', 'action', 'run_command')))).toEqual(
      [
        problem(
          'error',
          'There is no node "run_command".',
          'Remove it.',
          'old',
        ),
      ],
    );
  });

  it('needs the column a Column is or Column has room checks, which the workflow has', () => {
    expect(
      problemsOf(
        withNodes(
          node('is', 'condition', 'column_is', {columnId: null, which: 'in'}),
          node('room', 'condition', 'column_has_room', {
            columnId: 'gone',
            max: 3,
          }),
        ),
      ),
    ).toEqual([
      problem('error', 'Column is has no column.', 'Pick its column.', 'is'),
      problem(
        'error',
        'Column has room has no column.',
        'Pick its column.',
        'room',
      ),
    ]);
  });

  it("needs a Move's column, and its task's number when it moves one by number", () => {
    expect(
      problemsOf(
        withNodes(
          node('nowhere', 'action', 'move', {columnId: null, target: 'this'}),
          node('which', 'action', 'move', {
            columnId: 'done',
            target: 'number',
            number: null,
          }),
          node('third', 'action', 'move', {
            columnId: 'done',
            target: 'number',
            number: 3,
          }),
        ),
      ),
    ).toEqual([
      problem(
        'error',
        'Move has no column to move to.',
        'Pick the column.',
        'nowhere',
      ),
      problem(
        'error',
        'Move has no task number.',
        'Give the number of the task it moves.',
        'which',
      ),
    ]);
  });

  it("needs a Send's, a Do work items', an Agent is's and a Clear session's named agent, which the workflow has, and something to say to it", () => {
    expect(
      problemsOf(
        withNodes(
          node('who', 'condition', 'agent_is', {agentId: null}),
          node('wipe', 'action', 'clear_session', {agentId: 'gone'}),
          node('lost', 'action', 'send', {agentId: 'gone', text: 'Hi.'}),
          node('mute', 'action', 'send', {agentId: 'build', text: '  '}),
          node('idle', 'action', 'do_work_items', {
            agentId: 'gone',
            text: '',
          }),
        ),
      ),
    ).toEqual([
      problem(
        'error',
        'Agent is has no agent.',
        'Pick one of the named agents.',
        'who',
      ),
      problem(
        'error',
        'Clear session has no agent.',
        'Pick one of the named agents.',
        'wipe',
      ),
      problem(
        'error',
        'Send has no agent.',
        'Pick one of the named agents.',
        'lost',
      ),
      problem(
        'error',
        'Send has nothing to say to its agent.',
        'Write the message.',
        'mute',
      ),
      problem(
        'error',
        'Do work items has no agent.',
        'Pick one of the named agents.',
        'idle',
      ),
      problem(
        'error',
        'Do work items has nothing to say to its agent.',
        'Write the message.',
        'idle',
      ),
    ]);
  });

  it("needs no agent on a Send to the column's agent, and warns of the columns with none", () => {
    const passing = (...agentIds: Array<string | null>): Workflow => ({
      ...withNodes(
        node('pass', 'action', 'send', {
          to: 'column',
          agentId: null,
          text: '{comment}',
        }),
      ),
      columns: [
        column('To do', 'wf', 1, 'unstarted', agentIds[0]),
        column('Doing', 'wf', 2, 'started', agentIds[1]),
        // Its id is the one Column is names.
        {...column('done', 'wf', 3, 'done', agentIds[2]), name: 'Done'},
      ],
    });
    const fix =
      'Pick an agent for each column, or comments there are read by no one.';

    expect(problemsOf(passing('build', 'build', 'build'))).toEqual([]);
    expect(problemsOf(passing('build', null, 'build'))).toEqual([
      problem(
        'warning',
        'Send goes to the column\'s agent, and "Doing" has none.',
        fix,
        'pass',
      ),
    ]);
    expect(problemsOf(passing(null, 'build', null))).toEqual([
      problem(
        'warning',
        'Send goes to the column\'s agent, and "To do", "Done" have none.',
        fix,
        'pass',
      ),
    ]);
  });

  it("needs a Has tag's tag and a Touches files' files", () => {
    expect(
      problemsOf(
        withNodes(
          node('tag', 'condition', 'has_tag', {tag: ' '}),
          node('files', 'condition', 'touches_files', {pattern: ''}),
        ),
      ),
    ).toEqual([
      problem('error', 'Has tag has no tag.', 'Name the tag.', 'tag'),
      problem(
        'error',
        'Touches files has no files.',
        'Give a path like src/db/**.',
        'files',
      ),
    ]);
  });

  it('lets a Before task moved chain only check and refuse, and a Refuse be only in one', () => {
    const base = working();
    const guarded: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('before', 'event', 'before_task_moved'),
        node('check', 'condition', 'test_cases_pass', {atLeast: null}),
        node('no', 'action', 'refuse', {reason: 'Tests first.'}),
        node('tell', 'action', 'send', {agentId: 'build', text: 'Wait.'}),
        node('stray', 'action', 'refuse', {reason: 'No.'}),
      ],
      wires: [
        ...base.wires,
        wire('w3', 'before', 'out', 'check'),
        wire('w4', 'check', 'false', 'no'),
        wire('w5', 'check', 'true', 'tell'),
        wire('w6', 'into', 'false', 'stray'),
      ],
    };

    expect(problemsOf(guarded)).toEqual([
      problem(
        'error',
        'Send comes after Before task moved, which can only check and refuse.',
        'Move it after On task moved instead.',
        'tell',
      ),
      problem(
        'error',
        'Refuse only works after Before task moved.',
        'Wire it after Before task moved.',
        'stray',
      ),
    ]);
  });

  it("doesn't count a Send only a Before task moved chain reaches", () => {
    const base = working();
    const beforeOnly: Workflow = {
      ...base,
      nodes: [...base.nodes, node('before', 'event', 'before_task_moved')],
      wires: [
        wire('w1', 'moved', 'out', 'into'),
        wire('w2', 'before', 'out', 'send'),
      ],
    };

    expect(problemsOf(beforeOnly)).toEqual([
      problem(
        'error',
        'No agent is ever told anything, so nothing happens to tasks.',
        'Wire an event, like On task moved, through to Do work items.',
      ),
      problem(
        'error',
        'Send comes after Before task moved, which can only check and refuse.',
        'Move it after On task moved instead.',
        'send',
      ),
    ]);
  });

  it('warns of a Refuse with no reason, after the errors', () => {
    const base = working();
    const guarded: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('before', 'event', 'before_task_moved'),
        node('no', 'action', 'refuse', {reason: ' '}),
        node('who', 'condition', 'agent_is', {agentId: null}),
      ],
      wires: [
        ...base.wires,
        wire('w3', 'before', 'out', 'no'),
        wire('w4', 'moved', 'out', 'who'),
      ],
    };

    expect(problemsOf(guarded)).toEqual([
      problem(
        'error',
        'Agent is has no agent.',
        'Pick one of the named agents.',
        'who',
      ),
      problem(
        'warning',
        'Refuse gives no reason.',
        'Say why, so the person knows.',
        'no',
      ),
    ]);
  });

  it('warns of a condition or action nothing is wired into, but never of an event', () => {
    const base = working();
    const loose: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('lonely', 'condition', 'moved_by', {by: 'person'}),
        node('idle', 'event', 'comment_added'),
      ],
    };

    expect(problemsOf(loose)).toEqual([
      problem(
        'warning',
        "Moved by isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'lonely',
      ),
    ]);
  });
});

describe('problems', () => {
  it("finds what is wrong with the workflow saved, or refuses one that doesn't exist", async () => {
    const {service} = setup();

    expect(await service.problems('wf1')).toEqual([
      problem(
        'error',
        'No done column.',
        'Mark a column "Done", so tasks can finish.',
      ),
      problem(
        'error',
        'Refuse only works after Before task moved.',
        'Wire it after Before task moved.',
        'refuse',
      ),
      problem(
        'warning',
        'Refuse gives no reason.',
        'Say why, so the person knows.',
        'refuse',
      ),
      problem(
        'warning',
        "Refuse isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'refuse',
      ),
    ]);
    await expect(service.problems('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });
});
