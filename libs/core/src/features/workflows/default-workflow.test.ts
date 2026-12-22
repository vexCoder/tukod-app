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
  INSTRUCTION_BLOCKS,
  isNodeType,
  NEW_AGENT_INSTRUCTIONS,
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
      listColumnsByWorkflow: () => Promise.resolve(columns),
    } as Partial<ColumnRepository> as ColumnRepository,
    workflowAgentRepository: {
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

  it('names each column, agent and node once', () => {
    for (const things of [shape.columns, shape.agents, shape.nodes]) {
      expect(new Set(things.map(t => t.ref)).size).toBe(things.length);
    }
  });

  it('has one column new tasks start in, its first, and one done column, its last', () => {
    const {length} = shape.columns;

    expect(shape.columns.map(c => c.category)).toEqual([
      'unstarted',
      ...Array<string>(length - 2).fill('started'),
      'done',
    ]);
  });

  it("has nodes of its types' kinds, with no setting the type lacks, naming only its own columns and agents", () => {
    const columns: unknown[] = shape.columns.map(c => c.ref);
    const agents: unknown[] = shape.agents.map(a => a.ref);
    /** What a setting names: one, several, or none. */
    const named = (value: unknown): unknown[] =>
      [value].flat().filter(id => id !== null && id !== undefined);
    const wrong = shape.nodes.flatMap(({ref, kind, type, config}) => {
      if (!isNodeType(type)) return [`${ref}: no type ${type}`];
      const {kind: right, defaults} = NODE_TYPES[type];
      return [
        ...(kind === right ? [] : [`${ref}: is a ${right}`]),
        ...Object.keys(config)
          .filter(key => !Object.hasOwn(defaults, key))
          .map(key => `${ref}: no setting ${key}`),
        ...[config.columnId, config.columnIds, config.fromColumnId]
          .flatMap(named)
          .filter(id => !columns.includes(id))
          .map(id => `${ref}: no column ${String(id)}`),
        ...[config.agentId, config.agentIds]
          .flatMap(named)
          .filter(id => !agents.includes(id))
          .map(id => `${ref}: no agent ${String(id)}`),
      ];
    });

    expect(wrong).toEqual([]);
  });

  it('tells its agents, and gives as reasons, only what can be filled in there, with no blocks', () => {
    const said = shape.nodes.flatMap(({ref, config}) =>
      [config.text, config.reason]
        .filter(text => text !== undefined)
        .map(text => ({ref, text})),
    );
    const unknown = said.flatMap(({ref, text}) => {
      const known = new Set<string>([
        ...TASK_BLANKS,
        ...eventsBefore(shape, ref).flatMap(e =>
          isNodeType(e) ? NODE_TYPES[e].blanks : [],
        ),
      ]);
      return blanksIn(text)
        .filter(blank => !known.has(blank))
        .map(blank => `${ref}: {${blank}}`);
    });

    expect(said.length).toBeGreaterThan(0);
    expect(unknown).toEqual([]);
  });

  it('starts each agent on every block and then its job, with only what can be filled in', () => {
    const known: string[] = [...INSTRUCTION_BLOCKS, ...TASK_BLANKS];

    for (const {instructions} of shape.agents) {
      expect(instructions.startsWith(`${NEW_AGENT_INSTRUCTIONS}\n\n`)).toBe(
        true,
      );
      const job = instructions.slice(NEW_AGENT_INSTRUCTIONS.length);
      expect(job.trim()).not.toBe('');
      expect(blanksIn(instructions).filter(b => !known.includes(b))).toEqual(
        [],
      );
    }
  });

  it('has no step for comments: an agent answers them anyway', () => {
    expect(shape.nodes.filter(n => n.type === 'comment_added')).toEqual([]);
  });
});
