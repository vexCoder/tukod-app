import type {
  ColumnCategory,
  ColumnRecord,
  ColumnRepository,
  NodeKind,
  NodePort,
  WireRecord,
  WireRepository,
  WorkflowAgentRecord,
  WorkflowAgentRepository,
  WorkflowNodeRecord,
  WorkflowNodeRepository,
  WorkflowRecord,
  WorkflowRepository,
  WorkflowShape,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {DEFAULT_WORKFLOW} from './default-workflow';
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
  WorkflowNotFoundError,
} from './workflow.errors';
import {
  problemsOf,
  type Workflow,
  type WorkflowProblem,
  WorkflowService,
} from './workflow.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const workflow = (
  id: string,
  taskId: string | null = null,
  copiedFromId: string | null = null,
): WorkflowRecord => ({
  id,
  name: id,
  taskId,
  copiedFromId,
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
  scope: 'item',
  instructions: '',
  forkFromAgentId: null,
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
 * Mocks that answer the way the real repositories do. `wf1` is saved, with
 * columns a and b, agents build and review, Start and End, and On item moved
 * wired through Column is to a Send, with a Refuse on its own; `board` is
 * task t1's board, with column c, where W1 is, and agent theirs.
 */
function setup() {
  let workflows = [
    workflow('wf1'),
    workflow('board', 't1', 'wf1'),
    workflow('other-board', 't9', 'wf1'),
  ];
  let columns = [
    column('a', 'wf1', 1, 'unstarted'),
    column('b', 'wf1', 2),
    column('c', 'board', 1),
  ];
  let agents = [
    agent('build', 'wf1', 1),
    agent('review', 'wf1', 2),
    agent('theirs', 'board', 1),
  ];
  let nodes = [
    node('start', 'event', 'start', {columnId: null}),
    node('end', 'event', 'end'),
    node('moved', 'event', 'item_moved'),
    node('into', 'condition', 'column_is', {columnId: 'b', which: 'to'}),
    node('send', 'action', 'send', {agentId: 'build', text: 'Do it.'}),
    node('refuse', 'action', 'refuse', {reason: ''}),
    node('other', 'event', 'item_moved', {}, 'board'),
  ];
  let wires = [
    wire('w-moved', 'moved', 'out', 'into'),
    wire('w-into', 'into', 'true', 'send'),
  ];
  const items = [{id: 'w1', taskId: 't1', columnId: 'c'} as WorkItemRecord];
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
    getWorkflowByTask: vi
      .fn<WorkflowRepository['getWorkflowByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(workflows.find(w => w.taskId === taskId) ?? null),
      ),
    listWorkflows: vi
      .fn<WorkflowRepository['listWorkflows']>()
      .mockImplementation(() =>
        Promise.resolve(workflows.filter(w => w.taskId === null)),
      ),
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
    // Like the real one: tasks' boards copied from it, not saved copies.
    countBoardsFrom: vi
      .fn<WorkflowRepository['countBoardsFrom']>()
      .mockImplementation(id =>
        Promise.resolve(
          workflows.filter(w => w.copiedFromId === id && w.taskId !== null)
            .length,
        ),
      ),
    seedWorkflow: vi
      .fn<WorkflowRepository['seedWorkflow']>()
      .mockResolvedValue(workflow('seeded')),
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
  const workItemRepository = {
    listWorkItemsByTask: vi
      .fn<WorkItemRepository['listWorkItemsByTask']>()
      .mockImplementation(taskId =>
        Promise.resolve(items.filter(i => i.taskId === taskId)),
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
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
  });
  return {
    service,
    workflowRepository,
    columnRepository,
    workflowAgentRepository,
    workflowNodeRepository,
    wireRepository,
  };
}

describe('saved workflows', () => {
  it('lists the saved ones only, each with how many tasks use it', async () => {
    const {service} = setup();

    expect(await service.listWorkflows()).toEqual([
      {...workflow('wf1'), usedBy: 2},
    ]);
  });

  it('duplicates a saved workflow under its name and "copy", or the name given, trimmed', async () => {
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
      ['wf1', {name: 'wf1 copy', taskId: null}],
      ['wf1', {name: 'Bugs', taskId: null}],
    ]);
  });

  it('gives a workflow whole: its columns, agents, nodes and wires; or refuses one that does not exist', async () => {
    const {service} = setup();

    expect(await service.getWorkflow('wf1')).toEqual({
      workflow: workflow('wf1'),
      columns: [column('a', 'wf1', 1, 'unstarted'), column('b', 'wf1', 2)],
      agents: [agent('build', 'wf1', 1), agent('review', 'wf1', 2)],
      nodes: [
        node('start', 'event', 'start', {columnId: null}),
        node('end', 'event', 'end'),
        node('moved', 'event', 'item_moved'),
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

  it('makes a saved one, its name trimmed, with nothing but its Start and End', async () => {
    const {service, workflowRepository, workflowNodeRepository} = setup();

    const made = await service.createWorkflow(' Bug fix ');

    expect(made).toEqual({...workflow('wf-new'), name: 'Bug fix'});
    expect(workflowRepository.createWorkflow.mock.calls).toEqual([
      [{name: 'Bug fix', taskId: null}],
    ]);
    expect(workflowNodeRepository.createNode.mock.calls).toEqual([
      [
        {
          workflowId: 'wf-new',
          kind: 'event',
          type: 'start',
          config: {columnId: null},
          x: expect.any(Number),
          y: expect.any(Number),
        },
      ],
      [
        {
          workflowId: 'wf-new',
          kind: 'event',
          type: 'end',
          config: {},
          x: expect.any(Number),
          y: expect.any(Number),
        },
      ],
    ]);
  });

  it('refuses a blank name, and makes nothing', async () => {
    const {service, workflowRepository, workflowNodeRepository} = setup();

    await expect(service.createWorkflow(' ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );
    expect(workflowRepository.createWorkflow).not.toHaveBeenCalled();
    expect(workflowNodeRepository.createNode).not.toHaveBeenCalled();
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

  it('removes a saved one, but never a board', async () => {
    const {service, workflowRepository} = setup();

    await service.removeWorkflow('wf1');
    await expect(service.removeWorkflow('board')).rejects.toStrictEqual(
      new WorkflowNotFoundError('board'),
    );
    await expect(service.removeWorkflow('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );

    expect(workflowRepository.deleteWorkflow.mock.calls).toEqual([['wf1']]);
  });

  it('seeds Default with its shape', async () => {
    const {service, workflowRepository} = setup();

    expect(await service.seedDefaultWorkflow()).toEqual(workflow('seeded'));
    expect(workflowRepository.seedWorkflow).toHaveBeenCalledWith(
      'Default',
      DEFAULT_WORKFLOW,
    );
  });
});

describe('boards', () => {
  it("gives a task's board whole, and its columns; nothing for a task with none", async () => {
    const {service} = setup();

    expect(await service.getBoard('t1')).toEqual({
      workflow: workflow('board', 't1', 'wf1'),
      columns: [column('c', 'board', 1)],
      agents: [agent('theirs', 'board', 1)],
      nodes: [node('other', 'event', 'item_moved', {}, 'board')],
      wires: [],
    });
    expect(await service.listBoardColumns('t1')).toEqual([
      column('c', 'board', 1),
    ]);
    expect(await service.getBoard('t2')).toBeNull();
    expect(await service.listBoardColumns('t2')).toEqual([]);
  });

  it('picks the workflow given for a new task, or the first saved, or none', async () => {
    const {service, workflowRepository} = setup();

    expect(await service.workflowForNewTask('wf1')).toEqual(workflow('wf1'));
    expect(await service.workflowForNewTask()).toEqual(workflow('wf1'));
    await expect(service.workflowForNewTask('board')).rejects.toStrictEqual(
      new WorkflowNotFoundError('board'),
    );
    workflowRepository.listWorkflows.mockResolvedValue([]);
    expect(await service.workflowForNewTask()).toBeNull();
  });

  it('makes a board as a copy named like the saved workflow, and only from a saved one', async () => {
    const {service, workflowRepository} = setup();

    const board = await service.makeBoard('t2', 'wf1');

    expect(workflowRepository.copyWorkflow).toHaveBeenCalledWith('wf1', {
      name: 'wf1',
      taskId: 't2',
    });
    expect(board.workflow).toMatchObject({name: 'wf1', taskId: 't2'});
    await expect(service.makeBoard('t2', 'board')).rejects.toStrictEqual(
      new WorkflowNotFoundError('board'),
    );
  });

  it('saves a board as a new workflow, and refuses a task with no board or a blank name', async () => {
    const {service, workflowRepository} = setup();

    await service.saveBoardAsWorkflow('t1', ' Mine ');
    await expect(service.saveBoardAsWorkflow('t2', 'x')).rejects.toStrictEqual(
      new NoBoardError('t2'),
    );
    await expect(service.saveBoardAsWorkflow('t1', ' ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );

    expect(workflowRepository.copyWorkflow.mock.calls).toEqual([
      ['board', {name: 'Mine', taskId: null}],
    ]);
  });
});

describe('columns', () => {
  it('adds a started, gray column unless told otherwise, its name trimmed', async () => {
    const {service, columnRepository} = setup();

    await service.addColumn('wf1', {name: ' Review '});
    await service.addColumn('wf1', {
      name: 'Shipped',
      category: 'done',
      color: 'teal',
    });

    expect(columnRepository.createColumn.mock.calls).toEqual([
      [{workflowId: 'wf1', name: 'Review', category: 'started', color: 'gray'}],
      [{workflowId: 'wf1', name: 'Shipped', category: 'done', color: 'teal'}],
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

  it("removes a saved workflow's column, and a board's while no work item is in it", async () => {
    const {service, columnRepository} = setup();

    await service.removeColumn('a');
    await expect(service.removeColumn('c')).rejects.toStrictEqual(
      new ColumnInUseError('c'),
    );
    await expect(service.removeColumn('nope')).rejects.toStrictEqual(
      new ColumnNotFoundError('nope'),
    );

    expect(columnRepository.deleteColumn.mock.calls).toEqual([['a']]);
  });
});

describe('named agents', () => {
  it('adds Claude Code in auto, one per work item, with no role, unless told otherwise', async () => {
    const {service, workflowAgentRepository} = setup();

    await service.addAgent('wf1', {name: ' Build '});
    await service.addAgent('wf1', {
      name: 'Reviewer',
      agent: 'codex',
      mode: ' plan ',
      model: ' opus ',
      effort: 'high',
      scope: 'task',
      instructions: ' Review the diff. ',
      forkFromAgentId: 'build',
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
          scope: 'item',
          instructions: '',
          forkFromAgentId: null,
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
          scope: 'task',
          instructions: 'Review the diff.',
          forkFromAgentId: 'build',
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
          scope: 'item',
          instructions: '',
          forkFromAgentId: null,
        },
      ],
    ]);
  });

  it("refuses a blank name, a fork from an agent the workflow doesn't have, or a workflow that does not exist", async () => {
    const {service, workflowAgentRepository} = setup();

    await expect(service.addAgent('wf1', {name: ' '})).rejects.toStrictEqual(
      new BlankAgentNameError(),
    );
    await expect(
      service.addAgent('wf1', {name: 'x', forkFromAgentId: 'theirs'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('theirs'));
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
      scope: 'task',
      instructions: ' Look closely. ',
    });
    await service.updateAgent('review', {forkFromAgentId: 'build'});
    await service.updateAgent('review', {forkFromAgentId: null});

    expect(workflowAgentRepository.updateAgent.mock.calls).toEqual([
      ['review', {name: 'Reviewer', mode: null}],
      [
        'review',
        {
          model: 'sonnet',
          effort: null,
          scope: 'task',
          instructions: 'Look closely.',
        },
      ],
      ['review', {forkFromAgentId: 'build'}],
      ['review', {forkFromAgentId: null}],
    ]);
  });

  it("refuses a blank name, a fork from itself or from an agent its workflow doesn't have, or an agent that does not exist", async () => {
    const {service, workflowAgentRepository} = setup();

    await expect(
      service.updateAgent('review', {name: ' '}),
    ).rejects.toStrictEqual(new BlankAgentNameError());
    await expect(
      service.updateAgent('review', {forkFromAgentId: 'review'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('review'));
    await expect(
      service.updateAgent('review', {forkFromAgentId: 'theirs'}),
    ).rejects.toStrictEqual(new AgentNotFoundError('theirs'));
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
          config: {agentId: null, text: ''},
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

  it('refuses Start and End, a type there is none of, or a workflow that does not exist', async () => {
    const {service, workflowNodeRepository} = setup();

    await expect(
      service.addNode('wf1', {type: 'start', x: 0, y: 0}),
    ).rejects.toStrictEqual(new FixedNodeError('Start'));
    await expect(
      service.addNode('wf1', {type: 'end', x: 0, y: 0}),
    ).rejects.toStrictEqual(new FixedNodeError('End'));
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

  it('removes one with its wires, but never Start or End', async () => {
    const {service, workflowNodeRepository} = setup();

    await service.removeNode('into');
    await expect(service.removeNode('start')).rejects.toStrictEqual(
      new FixedNodeError('Start'),
    );
    await expect(service.removeNode('end')).rejects.toStrictEqual(
      new FixedNodeError('End'),
    );
    await expect(service.removeNode('nope')).rejects.toStrictEqual(
      new NodeNotFoundError('nope'),
    );

    expect(workflowNodeRepository.deleteNode.mock.calls).toEqual([['into']]);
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
      fromNodeId: 'start',
      fromPort: 'out',
      toNodeId: 'into',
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
          fromNodeId: 'start',
          fromPort: 'out',
          toNodeId: 'into',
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
      new BadWireError('On item moved has no way out called "true".'),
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
 * something when a work item moves into Done.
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
      node('start', 'event', 'start', {columnId: null}),
      node('end', 'event', 'end'),
      node('moved', 'event', 'item_moved'),
      node('into', 'condition', 'column_is', {columnId: 'done', which: 'to'}),
      node('send', 'action', 'send', {agentId: 'build', text: 'Hand it over.'}),
    ],
    wires: [
      wire('w1', 'moved', 'out', 'into'),
      wire('w2', 'into', 'true', 'send'),
    ],
  };
}

/** `working()` with these nodes added, each wired after On item moved. */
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

  it('finds none in the Default workflow', () => {
    // As the repository makes it: each ref becomes the id.
    const made = (shape: WorkflowShape): Workflow => ({
      workflow: workflow('default'),
      columns: shape.columns.map(({ref, ...c}, at) => ({
        ...c,
        id: ref,
        workflowId: 'default',
        position: at + 1,
        ...stamped,
      })),
      agents: shape.agents.map(({ref, forkFrom, ...a}, at) => ({
        ...a,
        id: ref,
        workflowId: 'default',
        position: at + 1,
        forkFromAgentId: forkFrom,
        ...stamped,
      })),
      nodes: shape.nodes.map(({ref, ...n}) => ({
        ...n,
        id: ref,
        workflowId: 'default',
        ...stamped,
      })),
      wires: shape.wires.map((w, at) =>
        wire(`w${at}`, w.from, w.port, w.to, 'default'),
      ),
    });

    expect(problemsOf(made(DEFAULT_WORKFLOW))).toEqual([]);
  });

  it('needs a column new work items land in, and a done column', () => {
    const base = working();

    expect(
      problemsOf({
        ...base,
        columns: [column('todo', 'wf', 1), column('done', 'wf', 2)],
      }),
    ).toEqual([
      problem(
        'error',
        'No column for new work items.',
        'Mark a column "Not started": new work items land in the first one.',
      ),
      problem(
        'error',
        'No done column.',
        'Mark a column "Done", so work items and the task can finish.',
      ),
    ]);
  });

  it('needs a Send that an event other than Before item moved reaches', () => {
    const base = working();
    const unwired = {...base, wires: [wire('w1', 'moved', 'out', 'into')]};

    expect(problemsOf(unwired)).toEqual([
      problem(
        'error',
        'No agent is ever sent anything, so nothing happens to work items.',
        'Wire an event, like On item moved, through to a Send.',
      ),
      problem(
        'warning',
        "Send isn't wired to anything before it, so it never runs.",
        'Wire it after an event, or remove it.',
        'send',
      ),
    ]);
  });

  it('counts a Send reached through a loop, or a condition false', () => {
    const base = working();
    const looped: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('again', 'condition', 'item_is', {state: 'idle'}),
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

  it("needs a Move's column, and its work item's number when it moves one by number", () => {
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
        'Move has no work item number.',
        'Give the number of the work item it moves.',
        'which',
      ),
    ]);
  });

  it("needs a Send's, an Agent is's and a Clear session's named agent, which the workflow has, and something to send", () => {
    expect(
      problemsOf(
        withNodes(
          node('who', 'condition', 'agent_is', {agentId: null}),
          node('wipe', 'action', 'clear_session', {agentId: 'gone'}),
          node('lost', 'action', 'send', {agentId: 'gone', text: 'Hi.'}),
          node('mute', 'action', 'send', {agentId: 'build', text: '  '}),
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
        'Send has nothing to send.',
        'Write the message.',
        'mute',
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

  it('needs the column Start watches to be there, when it watches one', () => {
    const base = working();
    const watching = (columnId: string | null): Workflow => ({
      ...base,
      nodes: base.nodes.map(n =>
        n.id === 'start' ? {...n, config: {columnId}} : n,
      ),
    });

    expect(problemsOf(watching('todo'))).toEqual([]);
    expect(problemsOf(watching('gone'))).toEqual([
      problem(
        'error',
        'Start watches a column the workflow no longer has.',
        'Pick its column.',
        'start',
      ),
    ]);
  });

  it('lets a Before item moved chain only check and refuse, and a Refuse be only in one', () => {
    const base = working();
    const guarded: Workflow = {
      ...base,
      nodes: [
        ...base.nodes,
        node('before', 'event', 'before_item_moved'),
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
        'Send comes after Before item moved, which can only check and refuse.',
        'Move it after On item moved instead.',
        'tell',
      ),
      problem(
        'error',
        'Refuse only works after Before item moved.',
        'Wire it after Before item moved.',
        'stray',
      ),
    ]);
  });

  it("doesn't count a Send only a Before item moved chain reaches", () => {
    const base = working();
    const beforeOnly: Workflow = {
      ...base,
      nodes: [...base.nodes, node('before', 'event', 'before_item_moved')],
      wires: [
        wire('w1', 'moved', 'out', 'into'),
        wire('w2', 'before', 'out', 'send'),
      ],
    };

    expect(problemsOf(beforeOnly)).toEqual([
      problem(
        'error',
        'No agent is ever sent anything, so nothing happens to work items.',
        'Wire an event, like On item moved, through to a Send.',
      ),
      problem(
        'error',
        'Send comes after Before item moved, which can only check and refuse.',
        'Move it after On item moved instead.',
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
        node('before', 'event', 'before_item_moved'),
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
        'Mark a column "Done", so work items and the task can finish.',
      ),
      problem(
        'error',
        'Refuse only works after Before item moved.',
        'Wire it after Before item moved.',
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
