import type {
  ColumnRecord,
  ColumnRepository,
  TransitionRecord,
  TransitionRepository,
  WorkflowRecord,
  WorkflowRepository,
  WorkItemRecord,
  WorkItemRepository,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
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
import {DEFAULT_WORKFLOW, WorkflowService} from './workflow.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

const workflow = (
  id: string,
  taskId: string | null = null,
): WorkflowRecord => ({
  id,
  name: id,
  taskId,
  ...stamped,
});

const column = (
  id: string,
  workflowId: string,
  position: number,
): ColumnRecord => ({
  id,
  workflowId,
  name: id,
  position,
  x: 0,
  y: 0,
  kind: 'manual',
  category: 'started',
  color: 'gray',
  prompt: '',
  canEdit: false,
  session: 'item',
  onEnter: [],
  onLeave: [],
  ...stamped,
});

const transition = (
  id: string,
  workflowId: string,
  fromColumnId: string,
  toColumnId: string,
): TransitionRecord => ({
  id,
  workflowId,
  fromColumnId,
  toColumnId,
  name: id,
  trigger: 'manual',
  prompt: '',
  formLabel: null,
  before: [],
  after: [],
  ...stamped,
});

/**
 * Mocks that answer the way the real repositories do. `wf1` is saved, with
 * columns a and b and a transition from a to b; `board` is task t1's board,
 * with column c, where W1 is.
 */
function setup() {
  let workflows = [workflow('wf1'), workflow('board', 't1')];
  let columns = [
    column('a', 'wf1', 1),
    column('b', 'wf1', 2),
    column('c', 'board', 1),
  ];
  let transitions = [transition('ab', 'wf1', 'a', 'b')];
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
    deleteColumn: vi
      .fn<ColumnRepository['deleteColumn']>()
      .mockImplementation(id => {
        const found = columns.some(c => c.id === id);
        columns = columns.filter(c => c.id !== id);
        return Promise.resolve(found);
      }),
  };
  const transitionRepository = {
    createTransition: vi
      .fn<TransitionRepository['createTransition']>()
      .mockImplementation(input =>
        Promise.resolve({...transition('new', '', '', ''), ...input}),
      ),
    listTransitionsByWorkflow: vi
      .fn<TransitionRepository['listTransitionsByWorkflow']>()
      .mockImplementation(id =>
        Promise.resolve(transitions.filter(t => t.workflowId === id)),
      ),
    updateTransition: vi
      .fn<TransitionRepository['updateTransition']>()
      .mockImplementation(id =>
        Promise.resolve(transitions.some(t => t.id === id)),
      ),
    deleteTransition: vi
      .fn<TransitionRepository['deleteTransition']>()
      .mockImplementation(id => {
        const found = transitions.some(t => t.id === id);
        transitions = transitions.filter(t => t.id !== id);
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
    transitionRepository:
      transitionRepository as unknown as TransitionRepository,
    workItemRepository: workItemRepository as unknown as WorkItemRepository,
  });
  return {
    service,
    workflowRepository,
    columnRepository,
    transitionRepository,
  };
}

describe('saved workflows', () => {
  it('lists the saved ones only', async () => {
    const {service} = setup();

    expect(await service.listWorkflows()).toEqual([workflow('wf1')]);
  });

  it('gives a workflow whole, or refuses one that does not exist', async () => {
    const {service} = setup();

    expect(await service.getWorkflow('wf1')).toEqual({
      workflow: workflow('wf1'),
      columns: [column('a', 'wf1', 1), column('b', 'wf1', 2)],
      transitions: [transition('ab', 'wf1', 'a', 'b')],
    });
    await expect(service.getWorkflow('nope')).rejects.toStrictEqual(
      new WorkflowNotFoundError('nope'),
    );
  });

  it('makes a saved one, its name trimmed, and refuses a blank name', async () => {
    const {service, workflowRepository} = setup();

    await service.createWorkflow(' Bug fix ');
    await expect(service.createWorkflow(' ')).rejects.toStrictEqual(
      new BlankWorkflowNameError(),
    );

    expect(workflowRepository.createWorkflow.mock.calls).toEqual([
      [{name: 'Bug fix', taskId: null}],
    ]);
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
      workflow: workflow('board', 't1'),
      columns: [column('c', 'board', 1)],
      transitions: [],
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
  it('adds a manual, started, gray column that runs nothing, unless told otherwise', async () => {
    const {service, columnRepository} = setup();

    await service.addColumn('wf1', {name: ' Review '});
    await service.addColumn('wf1', {
      name: 'Build',
      kind: 'agent',
      category: 'unstarted',
      color: 'teal',
      canEdit: true,
      onLeave: [{type: 'test_cases_passed'}],
    });

    expect(columnRepository.createColumn.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          name: 'Review',
          x: 0,
          y: 0,
          kind: 'manual',
          category: 'started',
          color: 'gray',
          prompt: '',
          canEdit: false,
          session: 'item',
          onEnter: [],
          onLeave: [],
        },
      ],
      [
        {
          workflowId: 'wf1',
          name: 'Build',
          x: 0,
          y: 0,
          kind: 'agent',
          category: 'unstarted',
          color: 'teal',
          prompt: '',
          canEdit: true,
          session: 'item',
          onEnter: [],
          onLeave: [{type: 'test_cases_passed'}],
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

    await service.updateColumn('a', {name: ' Todo ', x: 40});
    await service.updateColumn('a', {prompt: 'Go.'});
    await service.updateColumn('a', {color: 'pink'});
    await expect(service.updateColumn('a', {name: ''})).rejects.toStrictEqual(
      new BlankColumnNameError(),
    );
    await expect(service.updateColumn('nope', {x: 1})).rejects.toStrictEqual(
      new ColumnNotFoundError('nope'),
    );

    expect(columnRepository.updateColumn.mock.calls.slice(0, 3)).toEqual([
      ['a', {name: 'Todo', x: 40}],
      ['a', {prompt: 'Go.'}],
      ['a', {color: 'pink'}],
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

describe('transitions', () => {
  it('adds a manual one that runs nothing, named after where it leads unless named', async () => {
    const {service, transitionRepository} = setup();

    await service.addTransition('wf1', {fromColumnId: 'b', toColumnId: 'a'});
    await service.removeTransition('ab');
    await service.addTransition('wf1', {
      fromColumnId: 'a',
      toColumnId: 'b',
      name: ' Ship ',
      trigger: 'auto',
      before: [{type: 'run_check', command: null}],
    });

    expect(transitionRepository.createTransition.mock.calls).toEqual([
      [
        {
          workflowId: 'wf1',
          fromColumnId: 'b',
          toColumnId: 'a',
          name: 'a',
          trigger: 'manual',
          prompt: '',
          formLabel: null,
          before: [],
          after: [],
        },
      ],
      [
        {
          workflowId: 'wf1',
          fromColumnId: 'a',
          toColumnId: 'b',
          name: 'Ship',
          trigger: 'auto',
          prompt: '',
          formLabel: null,
          before: [{type: 'run_check', command: null}],
          after: [],
        },
      ],
    ]);
  });

  it('refuses one into the column it leaves, between columns of another workflow, or one that is there', async () => {
    const {service, transitionRepository} = setup();

    await expect(
      service.addTransition('wf1', {fromColumnId: 'a', toColumnId: 'a'}),
    ).rejects.toStrictEqual(new SameColumnTransitionError());
    await expect(
      service.addTransition('wf1', {fromColumnId: 'c', toColumnId: 'a'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('c'));
    await expect(
      service.addTransition('wf1', {fromColumnId: 'a', toColumnId: 'c'}),
    ).rejects.toStrictEqual(new ColumnNotFoundError('c'));
    await expect(
      service.addTransition('wf1', {fromColumnId: 'a', toColumnId: 'b'}),
    ).rejects.toStrictEqual(new TransitionExistsError('a', 'b'));
    await expect(
      service.addTransition('nope', {fromColumnId: 'a', toColumnId: 'b'}),
    ).rejects.toStrictEqual(new WorkflowNotFoundError('nope'));
    expect(transitionRepository.createTransition).not.toHaveBeenCalled();
  });

  it('changes what is given, a blank form label being none, and refuses a missing one', async () => {
    const {service, transitionRepository} = setup();

    await service.updateTransition('ab', {name: ' Go ', formLabel: ' '});
    await service.updateTransition('ab', {formLabel: ' Why '});
    await service.updateTransition('ab', {
      after: [{type: 'send_prompt', text: 'On {task.key}.'}],
    });
    await expect(
      service.updateTransition('nope', {name: 'x'}),
    ).rejects.toStrictEqual(new TransitionNotFoundError('nope'));
    await expect(service.removeTransition('nope')).rejects.toStrictEqual(
      new TransitionNotFoundError('nope'),
    );

    expect(
      transitionRepository.updateTransition.mock.calls.slice(0, 3),
    ).toEqual([
      ['ab', {name: 'Go', formLabel: null}],
      ['ab', {formLabel: 'Why'}],
      ['ab', {after: [{type: 'send_prompt', text: 'On {task.key}.'}]}],
    ]);
  });
});
