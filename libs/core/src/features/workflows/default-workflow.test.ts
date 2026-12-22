import type {
  ColumnRepository,
  ProjectRepository,
  TaskRepository,
  WireRepository,
  WorkflowAgentRepository,
  WorkflowNodeRepository,
  WorkflowRepository,
  WorkflowShape,
} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {
  DEFAULT_WORKFLOW,
  READY_MADE_WORKFLOWS,
  REVIEW_WORKFLOW,
} from './default-workflow';
import {
  CONTEXT_BLANKS,
  isNodeType,
  ITEM_BLANKS,
  NODE_TYPES,
  TASK_BLANKS,
} from './node-types';
import {type Workflow, WorkflowService} from './workflow.service';

const stamped = {createdAt: new Date(0), updatedAt: new Date(0)};

/** The workflow as the repository makes it, each ref its id, with no wires yet. */
function unwired(shape: WorkflowShape): Workflow {
  const made = {workflowId: 'wf', ...stamped};
  return {
    workflow: {id: 'wf', name: 'wf', ...stamped},
    columns: shape.columns.map(({ref, ...column}, at) => ({
      ...column,
      ...made,
      id: ref,
      position: at + 1,
    })),
    agents: shape.agents.map(({ref, ...agent}, at) => ({
      ...agent,
      ...made,
      id: ref,
      position: at + 1,
    })),
    nodes: shape.nodes.map(({ref, ...node}) => ({...node, ...made, id: ref})),
    wires: [],
  };
}

/** The service on mocks that hold only this workflow, its wires not made yet. */
function serviceWith(shape: WorkflowShape) {
  const {workflow, columns, agents, nodes, wires} = unwired(shape);
  const createWire = vi
    .fn<WireRepository['createWire']>()
    .mockImplementation(input => {
      const made = {id: `w${wires.length + 1}`, ...input, ...stamped};
      wires.push(made);
      return Promise.resolve(made);
    });
  const service = new WorkflowService({
    workflowRepository: {
      getWorkflow: () => Promise.resolve(workflow),
    } as Partial<WorkflowRepository> as WorkflowRepository,
    columnRepository: {
      getColumn: id => Promise.resolve(columns.find(c => c.id === id) ?? null),
      listColumnsByWorkflow: () => Promise.resolve(columns),
      updateColumn: id => Promise.resolve(columns.some(c => c.id === id)),
    } as Partial<ColumnRepository> as ColumnRepository,
    workflowAgentRepository: {
      getAgent: id => Promise.resolve(agents.find(a => a.id === id) ?? null),
      listAgentsByWorkflow: () => Promise.resolve(agents),
    } as Partial<WorkflowAgentRepository> as WorkflowAgentRepository,
    workflowNodeRepository: {
      listNodesByWorkflow: () => Promise.resolve(nodes),
    } as Partial<WorkflowNodeRepository> as WorkflowNodeRepository,
    wireRepository: {
      createWire,
      listWiresByWorkflow: () => Promise.resolve([...wires]),
    } as Partial<WireRepository> as WireRepository,
    projectRepository: {} as ProjectRepository,
    taskRepository: {} as TaskRepository,
  });
  return {service, createWire};
}

/** The events whose chain leads to the node. */
function eventsBefore(shape: WorkflowShape, ref: string): string[] {
  const seen = new Set([ref]);
  for (const at of seen) {
    for (const wire of shape.wires) if (wire.to === at) seen.add(wire.from);
  }
  return shape.nodes
    .filter(n => n.kind === 'event' && seen.has(n.ref))
    .map(n => n.type);
}

const blanksIn = (text: unknown) =>
  [...String(text).matchAll(/\{([^{}]*)\}/g)].map(([, name = '']) => name);

it('are Default, which new projects get, then Build and review', () => {
  expect(READY_MADE_WORKFLOWS).toEqual([
    {name: 'Default', shape: DEFAULT_WORKFLOW},
    {name: 'Build and review', shape: REVIEW_WORKFLOW},
  ]);
});

describe.each(READY_MADE_WORKFLOWS)('$name', ({shape}) => {
  it('has only wires that can be made, each once, and nothing wrong once they are', async () => {
    const {service, createWire} = serviceWith(shape);

    for (const {from, port, to} of shape.wires) {
      await service.addWire('wf', {
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      });
    }

    // A wire there already is given back, not made again.
    expect(createWire).toHaveBeenCalledTimes(shape.wires.length);
    expect(await service.problems('wf')).toEqual([]);
  });

  it('names each column, agent and node once, and an agent of its own for every column', async () => {
    const {service} = serviceWith(shape);

    for (const things of [shape.columns, shape.agents, shape.nodes]) {
      expect(new Set(things.map(t => t.ref)).size).toBe(things.length);
    }
    expect(shape.columns.filter(c => c.agentId === null)).toEqual([]);
    // Refused unless the agent is the workflow's.
    for (const {ref, agentId} of shape.columns) {
      await service.updateColumn(ref, {agentId});
    }
  });

  it("has nodes of its types' kinds, with no setting the type lacks, naming only its own columns and agents", () => {
    const columns: unknown[] = [null, ...shape.columns.map(c => c.ref)];
    const agents: unknown[] = [null, ...shape.agents.map(a => a.ref)];
    const wrong = shape.nodes.flatMap(({ref, kind, type, config}) => {
      if (!isNodeType(type)) return [`${ref}: no type ${type}`];
      const {kind: right, defaults} = NODE_TYPES[type];
      const {columnId = null, fromColumnId = null, agentId = null} = config;
      return [
        ...(kind === right ? [] : [`${ref}: is a ${right}`]),
        ...Object.keys(config)
          .filter(key => !Object.hasOwn(defaults, key))
          .map(key => `${ref}: no setting ${key}`),
        ...[columnId, fromColumnId]
          .filter(id => !columns.includes(id))
          .map(id => `${ref}: no column ${String(id)}`),
        ...(agents.includes(agentId)
          ? []
          : [`${ref}: no agent ${String(agentId)}`]),
      ];
    });

    expect(wrong).toEqual([]);
  });

  it('tells its agents only what can be filled in there', () => {
    const told = shape.nodes.filter(n => 'text' in n.config);
    const unknown = told.flatMap(({ref, type, config}) => {
      const known = new Set<string>([
        ...CONTEXT_BLANKS.filter(blank => blank !== 'item'),
        ...TASK_BLANKS,
        // Only while a work item is being done is there one to tell of.
        ...(type === 'do_work_items' ? ['item', ...ITEM_BLANKS] : []),
        ...eventsBefore(shape, ref).flatMap(e =>
          isNodeType(e) ? NODE_TYPES[e].blanks : [],
        ),
      ]);
      return blanksIn(config.text)
        .filter(blank => !known.has(blank))
        .map(blank => `${ref}: {${blank}}`);
    });

    expect(told.length).toBeGreaterThan(0);
    expect(unknown).toEqual([]);
  });
});
