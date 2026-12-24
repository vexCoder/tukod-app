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
  OnlyColumnError,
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
): ColumnRecord => ({
  id,
  workflowId,
  name: id,
  position,
  category,
  color: 'gray',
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
 * Mocks that answer the way the real repositories do. `wf1` has columns a,
 * for new tasks, b, and z, the done one, agents build and review, and Task
 * moved wired through Which column?, b ticked, to a Send, with a Block on
 * its own. Projects p1 and p2 run on `wf2`: it has columns new, c, where
 * task t1 is, and end, and agent theirs. Project bare runs on none. `more`
 * adds nodes and wires to them.
 */
function setup(
  more: {nodes?: WorkflowNodeRecord[]; wires?: WireRecord[]} = {},
) {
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
    column('z', 'wf1', 3, 'done'),
    column('new', 'wf2', 1, 'unstarted'),
    column('c', 'wf2', 2),
    column('end', 'wf2', 3, 'done'),
  ];
  let agents = [
    agent('build', 'wf1', 1),
    agent('review', 'wf1', 2),
    agent('theirs', 'wf2', 1),
  ];
  let nodes = [
    node('moved', 'event', 'task_moved'),
    node('into', 'condition', 'column_is', {columnIds: ['b'], which: 'to'}),
    node('send', 'action', 'send', {agentId: 'build', text: 'Do it.'}),
    node('refuse', 'action', 'refuse', {reason: ''}),
    node('other', 'event', 'task_moved', {}, 'wf2'),
    ...(more.nodes ?? []),
  ];
  let wires = [
    wire('w-moved', 'moved', 'out', 'into'),
    wire('w-into', 'into', 'b', 'send'),
    ...(more.wires ?? []),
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
        const made = {...column('added', input.workflowId, 9), ...input};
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
      .mockImplementation((id, changes) => {
        const found = columns.some(c => c.id === id);
        columns = columns.map(c => (c.id === id ? {...c, ...changes} : c));
        return Promise.resolve(found);
      }),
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
      columns: [
        column('a', 'wf1', 1, 'unstarted'),
        column('b', 'wf1', 2),
        column('z', 'wf1', 3, 'done'),
      ],
      agents: [agent('build', 'wf1', 1), agent('review', 'wf1', 2)],
      nodes: [
        node('moved', 'event', 'task_moved'),
        node('into', 'condition', 'column_is', {columnIds: ['b'], which: 'to'}),
        node('send', 'action', 'send', {agentId: 'build', text: 'Do it.'}),
        node('refuse', 'action', 'refuse', {reason: ''}),
      ],
      wires: [
        wire('w-moved', 'moved', 'out', 'into'),
        wire('w-into', 'into', 'b', 'send'),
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
        },
      ],
      [
        {
          workflowId: 'wf-new',
          name: 'Done',
          category: 'done',
          color: 'green',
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
    const columns = [
      column('new', 'wf2', 1, 'unstarted'),
      column('c', 'wf2', 2),
      column('end', 'wf2', 3, 'done'),
    ];

    expect(await service.boardOf('p1')).toEqual({
      workflow: workflow('wf2'),
      columns,
      agents: [agent('theirs', 'wf2', 1)],
      nodes: [node('other', 'event', 'task_moved', {}, 'wf2')],
      wires: [],
    });
    expect(await service.columnsOf('p1')).toEqual(columns);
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

/** What kind each of the workflow's columns is, by its id. */
const kinds = async (service: WorkflowService, id = 'wf1') =>
  Object.fromEntries(
    (await service.getWorkflow(id)).columns.map(c => [c.id, c.category]),
  );

describe('columns', () => {
  it('adds a started, gray column unless told otherwise, its name trimmed', async () => {
    const {service, columnRepository} = setup();

    await service.addColumn('wf1', {name: ' Review '});
    await service.addColumn('wf1', {
      name: 'Checking',
      category: 'started',
      color: 'teal',
    });

    expect(columnRepository.createColumn.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          name: 'Review',
          category: 'started',
          color: 'gray',
        },
      ],
      [
        {
          workflowId: 'wf1',
          name: 'Checking',
          category: 'started',
          color: 'teal',
        },
      ],
    ]);
    // The one for new tasks and the done one stay what they are.
    expect(columnRepository.updateColumn).not.toHaveBeenCalled();
  });

  it.each([
    ['unstarted', 'a'],
    ['done', 'z'],
  ] as const)(
    'adds one that takes over being the %s one from the column that was, which is then a started one',
    async (category, was) => {
      const {service, columnRepository} = setup();

      const added = await service.addColumn('wf1', {name: 'Mine', category});

      expect(added.category).toBe(category);
      expect(columnRepository.updateColumn.mock.calls).toEqual([
        [was, {category: 'started'}],
      ]);
      expect(await kinds(service)).toEqual({
        a: 'unstarted',
        b: 'started',
        z: 'done',
        [was]: 'started',
        added: category,
      });
      // Another workflow's columns are left alone.
      expect(await kinds(service, 'wf2')).toEqual({
        new: 'unstarted',
        c: 'started',
        end: 'done',
      });
    },
  );

  it('refuses a blank name, or a workflow that does not exist', async () => {
    const {service, columnRepository} = setup();

    await expect(
      service.addColumn('wf1', {name: ' ', category: 'done'}),
    ).rejects.toStrictEqual(new BlankColumnNameError());
    await expect(
      service.addColumn('nope', {name: 'x', category: 'done'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(columnRepository.createColumn).not.toHaveBeenCalled();
    // Nothing was taken over for a column that isn't made.
    expect(columnRepository.updateColumn).not.toHaveBeenCalled();
  });

  it('changes what is given, the name trimmed, and refuses a blank name or a missing column', async () => {
    const {service, columnRepository} = setup();

    await service.updateColumn('b', {name: ' Doing '});
    await service.updateColumn('b', {color: 'pink'});
    await expect(
      service.updateColumn('b', {name: '', category: 'done'}),
    ).rejects.toStrictEqual(new BlankColumnNameError());
    await expect(
      service.updateColumn('nope', {color: 'red'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('nope'));

    expect(columnRepository.updateColumn.mock.calls).toEqual([
      ['b', {name: 'Doing'}],
      ['b', {color: 'pink'}],
    ]);
  });

  it.each([
    ['unstarted', 'a'],
    ['done', 'z'],
  ] as const)(
    'makes a column the %s one, taking it over from the one that was, which is then a started one',
    async (category, was) => {
      const {service, columnRepository} = setup();

      await service.updateColumn('b', {name: 'Mine', category});

      expect(columnRepository.updateColumn.mock.calls).toEqual([
        [was, {category: 'started'}],
        ['b', {name: 'Mine', category}],
      ]);
      expect(await kinds(service)).toEqual({
        a: 'unstarted',
        z: 'done',
        [was]: 'started',
        b: category,
      });
    },
  );

  it("won't have the column for new tasks, or the done one, just stop being it", async () => {
    const {service, columnRepository} = setup();

    for (const [id, category, others] of [
      ['a', 'unstarted', ['started', 'done']],
      ['z', 'done', ['started', 'unstarted']],
    ] as const) {
      for (const other of others) {
        await expect(
          service.updateColumn(id, {category: other}),
        ).rejects.toStrictEqual(new OnlyColumnError(category));
      }
    }
    expect(columnRepository.updateColumn).not.toHaveBeenCalled();

    // Saying again what it is changes nothing about it.
    await service.updateColumn('a', {name: 'Ideas', category: 'unstarted'});
    await service.updateColumn('b', {category: 'started'});
    expect(await kinds(service)).toEqual({
      a: 'unstarted',
      b: 'started',
      z: 'done',
    });
  });

  it('says to make another column the one first', () => {
    expect(new OnlyColumnError('unstarted').message).toBe(
      'A workflow always has one column new tasks start in. Make another column that one first.',
    );
    expect(new OnlyColumnError('done').message).toBe(
      'A workflow always has one Done column. Make another column that one first.',
    );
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

    await service.removeColumn('b');
    await expect(service.removeColumn('c')).rejects.toStrictEqual(
      new ColumnInUseError('c'),
    );
    await expect(service.removeColumn('nope')).rejects.toStrictEqual(
      new ColumnNotFoundError('nope'),
    );

    expect(taskRepository.listTasksByColumn.mock.calls).toEqual([['b'], ['c']]);
    expect(columnRepository.deleteColumn.mock.calls).toEqual([['b']]);
  });

  it('removes the wires out of the switches that went by a column with it, and no others', async () => {
    const {service} = setup();
    await service.addWire('wf1', {
      fromNodeId: 'into',
      fromPort: 'other',
      toNodeId: 'send',
    });

    await service.removeColumn('b');

    expect(
      (await service.getWorkflow('wf1')).wires.map(({fromNodeId, fromPort}) => [
        fromNodeId,
        fromPort,
      ]),
    ).toEqual([
      ['moved', 'out'],
      ['into', 'other'],
    ]);
  });

  it('never removes the column for new tasks, nor the done one, until another is it', async () => {
    const {service, columnRepository} = setup();

    await expect(service.removeColumn('a')).rejects.toStrictEqual(
      new OnlyColumnError('unstarted'),
    );
    await expect(service.removeColumn('z')).rejects.toStrictEqual(
      new OnlyColumnError('done'),
    );
    expect(columnRepository.deleteColumn).not.toHaveBeenCalled();

    await service.updateColumn('b', {category: 'done'});
    await service.removeColumn('z');
    expect(columnRepository.deleteColumn.mock.calls).toEqual([['z']]);
  });
});

describe('named agents', () => {
  it('adds Claude Code in auto, told every block, unless told otherwise', async () => {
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
    await service.addAgent('wf1', {
      name: 'Quiet',
      mode: ' ',
      model: '',
      instructions: '',
    });

    expect(workflowAgentRepository.createAgent.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          name: 'Build',
          agent: 'claude-code',
          mode: 'auto',
          model: null,
          effort: null,
          instructions: '{tukod}\n\n{project}\n\n{rules}\n\n{task}',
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

  it('makes one blank when all of its instructions are deleted', async () => {
    const {service, workflowAgentRepository} = setup();

    await service.updateAgent('review', {instructions: ' '});

    expect(workflowAgentRepository.updateAgent.mock.calls).toEqual([
      ['review', {instructions: ''}],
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
      config: {columnIds: ['b']},
    });
    await service.addNode('wf1', {type: 'move', x: 30, y: 40});
    await service.addNode('wf1', {type: 'session_finished', x: 0, y: 0});

    expect(workflowNodeRepository.createNode.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          kind: 'condition',
          type: 'column_is',
          config: {columnIds: ['b'], which: 'in'},
          x: 10,
          y: 20,
        },
      ],
      [
        {
          workflowId: 'wf1',
          kind: 'action',
          type: 'move',
          config: {
            columnId: null,
            target: 'this',
            fromColumnId: null,
            number: null,
          },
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

  it('starts a Which column? and a Which status? with every choice ticked', async () => {
    const {service, workflowNodeRepository} = setup();

    await service.addNode('wf1', {type: 'column_is', x: 0, y: 0});
    await service.addNode('wf1', {type: 'task_is', x: 0, y: 0});

    expect(
      workflowNodeRepository.createNode.mock.calls.map(([made]) => made.config),
    ).toEqual([
      {columnIds: ['a', 'b', 'z'], which: 'in'},
      {states: ['working', 'waiting', 'paused', 'idle']},
    ]);
  });

  it('starts a Send and a Reset with the first agent, unless told otherwise', async () => {
    const {service, workflowNodeRepository, workflowAgentRepository} = setup();
    const configs = () =>
      workflowNodeRepository.createNode.mock.calls.map(([made]) => made.config);
    const at = {x: 0, y: 0};

    await service.addNode('wf1', {type: 'send', ...at, config: {text: 'Hi.'}});
    await service.addNode('wf1', {type: 'clear_session', ...at});
    await service.addNode('wf1', {
      type: 'send',
      ...at,
      config: {agentId: 'review'},
    });
    await service.addNode('wf1', {
      type: 'clear_session',
      ...at,
      config: {agentId: null},
    });

    expect(configs()).toEqual([
      {agentId: 'build', text: 'Hi.'},
      {agentId: 'build'},
      {agentId: 'review', text: ''},
      {agentId: null},
    ]);

    // With no agent yet, there is none to start with.
    workflowAgentRepository.listAgentsByWorkflow.mockResolvedValue([]);
    await service.addNode('wf1', {type: 'send', ...at});
    expect(configs().at(-1)).toEqual({agentId: null, text: ''});
  });

  it("leaves an event for any agent, and a check of the agent for none, until they're picked", async () => {
    const {service, workflowNodeRepository} = setup();

    for (const type of ['session_stuck', 'question_asked', 'agent_is']) {
      await service.addNode('wf1', {type, x: 0, y: 0});
    }

    expect(
      workflowNodeRepository.createNode.mock.calls.map(([made]) => made.config),
    ).toEqual([{agentId: null}, {agentId: null}, {agentIds: []}]);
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
      ['into', {config: {columnIds: ['b'], which: 'in'}}],
    ]);
  });

  it('refuses a setting the event before it can’t have, but lets one wrong already be changed', async () => {
    const {service, workflowNodeRepository} = setup({
      nodes: [
        node('finished', 'event', 'session_finished'),
        node('in', 'condition', 'column_is', {columnIds: ['b'], which: 'in'}),
        node('late', 'condition', 'column_is', {columnIds: ['b'], which: 'to'}),
      ],
      wires: [
        wire('w-in', 'finished', 'out', 'in'),
        wire('w-late', 'finished', 'out', 'late'),
      ],
    });

    await expect(
      service.updateNode('in', {config: {which: 'to'}}),
    ).rejects.toStrictEqual(
      new BadWireError('Which column? needs a task move.'),
    );
    expect(workflowNodeRepository.updateNode).not.toHaveBeenCalled();
    await service.updateNode('late', {config: {columnIds: ['a']}});

    expect(workflowNodeRepository.updateNode.mock.calls).toEqual([
      ['late', {config: {columnIds: ['a'], which: 'to'}}],
    ]);
  });

  it('takes the wires out of a choice no longer ticked along, and no others', async () => {
    const {service} = setup();
    const add = (fromPort: NodePort) =>
      service.addWire('wf1', {
        fromNodeId: 'into',
        fromPort,
        toNodeId: 'send',
      });
    const ways = async () =>
      (await service.getWorkflow('wf1')).wires.map(w => w.fromPort);
    await add('other');

    await service.updateNode('into', {x: 9});
    await service.updateNode('into', {config: {which: 'from'}});
    await service.updateNode('into', {config: {columnIds: ['a', 'b']}});
    expect(await ways()).toEqual(['out', 'b', 'other']);

    await service.updateNode('into', {config: {columnIds: ['a']}});
    expect(await ways()).toEqual(['out', 'other']);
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
      fromPort: 'other',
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
      fromPort: 'other',
      toNodeId: 'send',
    });
    expect(wireRepository.createWire.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          fromNodeId: 'into',
          fromPort: 'other',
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
        fromPort: 'b',
        toNodeId: 'send',
      }),
    ).toEqual(wire('w-into', 'into', 'b', 'send'));
    expect(wireRepository.createWire).not.toHaveBeenCalled();
  });

  it('refuses a wire into an event, from a way out its node lacks, or from a node to itself', async () => {
    const {service, wireRepository} = setup();
    const add = (fromNodeId: string, fromPort: NodePort, toNodeId: string) =>
      service.addWire('wf1', {fromNodeId, fromPort, toNodeId});

    await expect(add('into', 'b', 'moved')).rejects.toStrictEqual(
      new BadWireError('Nothing is wired into an event: it starts a chain.'),
    );
    await expect(add('moved', 'yes', 'into')).rejects.toStrictEqual(
      new BadWireError('On task moved has no way out called "yes".'),
    );
    await expect(add('into', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError('Which column? has no way out called "out".'),
    );
    // Not ticked, or on another board.
    await expect(add('into', 'a', 'send')).rejects.toStrictEqual(
      new BadWireError('Which column? has no way out called "a".'),
    );
    await expect(add('refuse', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError('Block has no way out called "out".'),
    );
    await expect(add('send', 'out', 'send')).rejects.toStrictEqual(
      new BadWireError("A node can't be wired to itself."),
    );
    expect(wireRepository.createWire).not.toHaveBeenCalled();
  });

  it('refuses a wire to a node the event before it can’t have, saying why, as it lists them', async () => {
    const {service, wireRepository} = setup();

    await expect(
      service.addWire('wf1', {
        fromNodeId: 'into',
        fromPort: 'other',
        toNodeId: 'refuse',
      }),
    ).rejects.toStrictEqual(
      new BadWireError('Block only works after On before move.'),
    );
    expect(wireRepository.createWire).not.toHaveBeenCalled();
    expect((await service.wiring('wf1')).refused).toContainEqual({
      fromNodeId: 'into',
      toNodeId: 'refuse',
      message: 'Block only works after On before move.',
    });
    await expect(service.wiring('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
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
      node('into', 'condition', 'column_is', {
        columnIds: ['done'],
        which: 'to',
      }),
      node('send', 'action', 'send', {agentId: 'build', text: 'Hand it over.'}),
    ],
    wires: [
      wire('w1', 'moved', 'out', 'into'),
      wire('w2', 'into', 'done', 'send'),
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

  it('needs a Send that an event other than On before move reaches', () => {
    const base = working();
    const unwired = {...base, wires: [wire('w1', 'moved', 'out', 'into')]};

    expect(problemsOf(unwired)).toEqual([
      problem(
        'error',
        'No agent is ever told anything, so nothing happens to tasks.',
        'Wire an event, like On task moved, through to a Send.',
      ),
      problem(
        'warning',
        "Send isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'send',
      ),
    ]);
  });

  it("counts a Send reached through a loop, or a switch's other", () => {
    const base = working();
    const looped: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('again', 'condition', 'task_is', {states: ['idle']}),
      ],
      wires: [
        wire('w1', 'moved', 'out', 'into'),
        wire('w2', 'into', 'other', 'again'),
        wire('w3', 'again', 'idle', 'into'),
        wire('w4', 'again', 'other', 'send'),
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

  it('needs the column a Which column? or a Column has room? checks, which the workflow has', () => {
    expect(
      problemsOf(
        withNodes(
          node('none', 'condition', 'column_is', {columnIds: [], which: 'in'}),
          node('gone', 'condition', 'column_is', {
            columnIds: ['gone', null],
            which: 'in',
          }),
          node('unset', 'condition', 'column_is', {which: 'in'}),
          node('one', 'condition', 'column_is', {
            columnIds: ['gone', 'done'],
            which: 'in',
          }),
          node('room', 'condition', 'column_has_room', {
            columnId: 'gone',
            max: 3,
          }),
        ),
      ),
    ).toEqual([
      ...['none', 'gone', 'unset'].map(id =>
        problem(
          'error',
          'Which column? has no column.',
          'Pick its column.',
          id,
        ),
      ),
      problem(
        'error',
        'Column has room? has no column.',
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

  it("needs a Send's, a From agent?'s and a Reset's agent, which the workflow has, and something to say to it", () => {
    const fix = 'Pick one of the agents.';

    const base = withNodes(
      node('finished', 'event', 'session_finished', {agentId: null}),
      node('who', 'condition', 'agent_is', {agentIds: []}),
      node('who-gone', 'condition', 'agent_is', {agentIds: ['gone']}),
      node('who-one', 'condition', 'agent_is', {agentIds: ['gone', 'build']}),
    );
    const asked: Workflow = {
      ...base,
      wires: base.wires.flatMap(w => {
        if (w.toNodeId === 'finished') return [];
        return w.toNodeId.startsWith('who')
          ? [{...w, fromNodeId: 'finished'}]
          : [w];
      }),
    };

    expect(problemsOf(asked)).toEqual([
      problem('error', 'From agent? has no agent.', fix, 'who'),
      problem('error', 'From agent? has no agent.', fix, 'who-gone'),
    ]);
    expect(
      problemsOf(
        withNodes(
          node('wipe', 'action', 'clear_session', {agentId: 'gone'}),
          node('lost', 'action', 'send', {agentId: 'gone', text: 'Hi.'}),
          node('unset', 'action', 'send', {agentId: null, text: 'Hi.'}),
          node('mute', 'action', 'send', {agentId: 'build', text: '  '}),
        ),
      ),
    ).toEqual([
      problem('error', 'Reset has no agent.', fix, 'wipe'),
      problem('error', 'Send has no agent.', fix, 'lost'),
      problem('error', 'Send has no agent.', fix, 'unset'),
      problem(
        'error',
        'Send has nothing to say to its agent.',
        'Write the message.',
        'mute',
      ),
    ]);
  });

  it("needs a Has label?'s label and a Touches files?'s files, one that isn't blank", () => {
    expect(
      problemsOf(
        withNodes(
          node('label', 'condition', 'has_label', {labels: []}),
          node('label-blank', 'condition', 'has_label', {labels: [' ']}),
          node('label-one', 'condition', 'has_label', {labels: ['', 'ui']}),
          node('files', 'condition', 'touches_files', {patterns: []}),
          node('files-blank', 'condition', 'touches_files', {patterns: ['']}),
          node('files-one', 'condition', 'touches_files', {
            patterns: ['', 'src/**'],
          }),
        ),
      ),
    ).toEqual([
      ...['label', 'label-blank'].map(id =>
        problem('error', 'Has label? has no label.', 'Name the label.', id),
      ),
      ...['files', 'files-blank'].map(id =>
        problem(
          'error',
          'Touches files? has no files.',
          'Give a path like src/db/**.',
          id,
        ),
      ),
    ]);
  });

  it('lets a On before move chain only check and block the move, and a Block be only in one', () => {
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
        wire('w4', 'check', 'no', 'no'),
        wire('w5', 'check', 'yes', 'tell'),
        wire('w6', 'into', 'other', 'stray'),
      ],
    };

    expect(problemsOf(guarded)).toEqual([
      problem(
        'error',
        'Send comes after On before move, which can only check and block.',
        'Move it after On task moved instead.',
        'tell',
      ),
      problem(
        'error',
        'Block only works after On before move.',
        'Wire it after On before move.',
        'stray',
      ),
    ]);
  });

  it('finds a check whose event can’t have it, wired before that was refused', () => {
    const base = working();
    const wrong: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('finished', 'event', 'session_finished', {agentId: null}),
        node('by', 'condition', 'moved_by', {by: 'person'}),
        node('late', 'condition', 'column_is', {
          columnIds: ['done'],
          which: 'to',
        }),
        node('who', 'condition', 'agent_is', {agentIds: ['build']}),
      ],
      wires: [
        ...base.wires,
        wire('w3', 'finished', 'out', 'by'),
        wire('w4', 'by', 'yes', 'late'),
        wire('w5', 'moved', 'out', 'who'),
      ],
    };

    expect(problemsOf(wrong)).toEqual([
      problem(
        'error',
        'Moved by? needs a task move.',
        'Wire it after On task moved or On before move.',
        'by',
      ),
      problem(
        'error',
        'Which column? needs a task move.',
        'Wire it after On task moved or On before move, or set it to Is in.',
        'late',
      ),
      problem(
        'error',
        'From agent? needs an agent event.',
        'Wire it after On agent finished, On agent failed or On agent question.',
        'who',
      ),
    ]);
  });

  it("doesn't count a Send only a On before move chain reaches", () => {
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
        'Wire an event, like On task moved, through to a Send.',
      ),
      problem(
        'error',
        'Send comes after On before move, which can only check and block.',
        'Move it after On task moved instead.',
        'send',
      ),
    ]);
  });

  it('needs a Which status? to have a status ticked', () => {
    expect(
      problemsOf(
        withNodes(
          node('none', 'condition', 'task_is', {states: []}),
          node('stuck', 'condition', 'task_is', {states: ['stuck']}),
          node('one', 'condition', 'task_is', {states: ['idle']}),
        ),
      ),
    ).toEqual(
      ['none', 'stuck'].map(id =>
        problem('error', 'Which status? has no status.', 'Tick a status.', id),
      ),
    );
  });

  it('warns of an On agent finished that goes on to a Send or a Move with no Which status? on the way', () => {
    /** What comes after On agent finished: `path`, then `last`. */
    const after = (last: string, ...path: WorkflowNodeRecord[]) => {
      const base = working();
      const steps = [
        node('finished', 'event', 'session_finished', {agentId: 'build'}),
        ...path,
      ];
      const added =
        last === 'go'
          ? [
              node('go', 'action', 'move', {
                columnId: 'done',
                target: 'this',
              }),
            ]
          : [];
      const ids = [...steps.map(n => n.id), last];
      return problemsOf({
        ...base,
        nodes: [...base.nodes, ...steps, ...added],
        wires: [
          ...base.wires,
          ...ids
            .slice(1)
            .map((id, at) =>
              wire(
                `f${at}`,
                ids[at] ?? '',
                ids[at] === 'is'
                  ? 'idle'
                  : ids[at] === 'finished'
                    ? 'out'
                    : 'yes',
                id,
              ),
            ),
        ],
      });
    };
    const is = node('is', 'condition', 'task_is', {states: ['idle']});
    const done = node('all', 'condition', 'work_items_done');
    const warned = [
      problem(
        'warning',
        'On agent finished goes on even when the agent is paused or waits on you.',
        'Put Which status? after it, and go on from Idle.',
        'finished',
      ),
    ];

    expect(after('send')).toEqual(warned);
    expect(after('go', done)).toEqual(warned);
    expect(after('send', is)).toEqual([]);
    expect(after('go', is, done)).toEqual([]);
    expect(after('go', done, is)).toEqual([]);
  });

  it('warns of a Block with no reason, after the errors', () => {
    const base = working();
    const guarded: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('before', 'event', 'before_task_moved'),
        node('no', 'action', 'refuse', {reason: ' '}),
        node('finished', 'event', 'session_finished', {agentId: null}),
        node('who', 'condition', 'agent_is', {agentIds: []}),
      ],
      wires: [
        ...base.wires,
        wire('w3', 'before', 'out', 'no'),
        wire('w4', 'finished', 'out', 'who'),
      ],
    };

    expect(problemsOf(guarded)).toEqual([
      problem(
        'error',
        'From agent? has no agent.',
        'Pick one of the agents.',
        'who',
      ),
      problem(
        'warning',
        'Block gives no reason.',
        'Say why, so the person knows.',
        'no',
      ),
    ]);
  });

  it('warns of a check or action nothing is wired into, but never of an event', () => {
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
        "Moved by? isn't wired to anything before it, so it never runs.",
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
        'Block only works after On before move.',
        'Wire it after On before move.',
        'refuse',
      ),
      problem(
        'warning',
        'Block gives no reason.',
        'Say why, so the person knows.',
        'refuse',
      ),
      problem(
        'warning',
        "Block isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'refuse',
      ),
    ]);
    await expect(service.problems('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });
});
