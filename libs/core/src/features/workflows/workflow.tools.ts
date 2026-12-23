import {defineTool, MIN_AUTO_COMPACT, type AgentTool} from '@tukod/infra-agent';
import {z} from 'zod';
import {COL, ROW} from './default-workflow';
import {NODE_TYPES} from './node-types';
import type {WorkflowEvents} from './workflow-events';
import {
  AgentNotFoundError,
  ColumnNotFoundError,
  NodeNotFoundError,
  WireNotFoundError,
  WorkflowNotFoundError,
} from './workflow.errors';
import {
  COLUMN_COLORS,
  type Workflow,
  type WorkflowService,
} from './workflow.service';

/** What the workflow tools work through. */
export interface WorkflowToolServices {
  workflowService: WorkflowService;
  workflowEvents: WorkflowEvents;
}

const workflowName = z.string().describe("A workflow's name, like Default.");
const columnName = z.string().describe("The column's name.");
const agentName = z.string().describe("The named agent's name.");
const nodeId = z.string().describe("The node's id, as get_workflow gives it.");
const way = z
  .string()
  .describe(
    "The node's way out: out; yes or no for a check; for Which column? a ticked column's name, for Which status? a ticked status, and other for the rest, which the editor calls Else.",
  );
const category = z
  .enum(['unstarted', 'started', 'done'])
  .describe(
    'What a task in it is: not started, started, or done. There is always one not-started column, where new tasks start, and one done column, for tasks that are through: making another column either takes it over.',
  );
const color = z.enum(COLUMN_COLORS);
const autoCompact = z
  .union([
    z.literal('off'),
    z.literal('auto'),
    z.number().int().min(MIN_AUTO_COMPACT),
  ])
  .nullable()
  .describe(
    `When its conversations compact themselves: off, auto, or at a token count of ${MIN_AUTO_COMPACT} or more. null leaves it to Settings.`,
  );
const agentFields = {
  agent: z
    .string()
    .describe('Its coding agent, like claude-code or antigravity.'),
  mode: z.string().nullable(),
  model: z.string().nullable(),
  effort: z.string().nullable(),
  instructions: z
    .string()
    .describe(
      "All that it is told as it starts on a task: a template. {tukod} is how it works in tukod, {project} the project's details, {rules} its rules and {task} the task; {task.key}, {project.name} and the like work too. Its job goes after them. A new agent has the four blocks.",
    ),
  autoCompact,
};
/** What tukod does for a task with no node for it, as whoever makes a workflow must know. */
const BY_ITSELF = `What tukod does by itself, so no node or message has to:
- Moving a task to a done column closes nothing and deletes nothing: its agents' conversations and its folder stay until the person archives or deletes the task.
- A comment interrupts the agent it is for, which answers it and then carries on. It is for the agents it names, or else the last one told something on the task.
- An answer to a question goes back to the agent that asked it.
- An agent hears which column its task is in now, if that changed, with the next message it is sent.
- A paused agent waits for the person to continue it. A Send still reaches it and sets it going, so check Which status? before a Send that should leave it paused.
Committing is up to the person: have an agent commit the way they said they do it, and never add a commit they didn't ask for.`;
/** How the canvas is laid out, as every tool that places a node says it. */
const LAYOUT = `The canvas reads left to right and top to bottom, in pixels: a node's x and y are its top left corner. Keep ${COL} between columns and ${ROW} between rows, like the Default workflow: a chain runs along a row, each node ${COL} right of the one before, and the next chain starts ${ROW} below.`;
const x = z.number().int().describe('Its left edge on the canvas, in pixels.');
const y = z.number().int().describe('Its top edge on the canvas, in pixels.');
const config = z
  .record(z.string(), z.unknown())
  .describe(
    "Its settings, laid over what it has. A column or named agent can be given by its name, like {columnId: 'Review'} or {columnIds: ['Review', 'Done']}.",
  );

/** The keys of a node's settings that name a column, or a named agent. */
const COLUMN_KEYS = new Set(['columnId', 'columnIds', 'fromColumnId']);
const AGENT_KEYS = new Set(['agentId', 'agentIds']);

/**
 * The tools a chat changes workflows with, for the person. A project runs on
 * its workflow as it is now, so each change reaches its tasks at once. Each
 * is checked as the editor's are, and a screen showing it reads it again.
 */
export function workflowTools({
  workflowService,
  workflowEvents,
}: WorkflowToolServices): AgentTool[] {
  /** A saved workflow by its name. */
  const saved = async (name: string) => {
    const found = (await workflowService.listWorkflows()).find(w =>
      same(w.name, name),
    );
    if (!found) throw new WorkflowNotFoundError(name);
    return found;
  };

  /** A saved workflow by its name, whole. */
  const target = async (name: string): Promise<Workflow> =>
    workflowService.getWorkflow((await saved(name)).id);

  /** Tells whoever shows the workflow that it changed. */
  const changed = ({workflow}: Workflow) => {
    workflowEvents.changed(workflow.id);
  };

  const columnOf = (whole: Workflow, name: string) => {
    const column = whole.columns.find(c => same(c.name, name));
    if (!column) throw new ColumnNotFoundError(name);
    return column;
  };
  const agentOf = (whole: Workflow, name: string) => {
    const agent = whole.agents.find(a => same(a.name, name));
    if (!agent) throw new AgentNotFoundError(name);
    return agent;
  };
  const nodeOf = (whole: Workflow, id: string) => {
    const node = whole.nodes.find(n => n.id === id);
    if (!node) throw new NodeNotFoundError(id);
    return node;
  };

  /** A way out as it is kept: a switch's by a column is that column's id. */
  const portOf = (whole: Workflow, from: string, named: string) =>
    (nodeOf(whole, from).type === 'column_is' &&
      whole.columns.find(c => c.id === named || same(c.name, named))?.id) ||
    named;

  /** Settings with columns and named agents given by name turned to their ids. */
  const idsIn = (whole: Workflow, given: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(given).map(([key, value]) => {
        const id = (named: unknown): unknown => {
          if (typeof named !== 'string') return named;
          if (COLUMN_KEYS.has(key)) {
            const byId = whole.columns.find(c => c.id === named);
            return byId?.id ?? columnOf(whole, named).id;
          }
          if (AGENT_KEYS.has(key)) {
            const byId = whole.agents.find(a => a.id === named);
            return byId?.id ?? agentOf(whole, named).id;
          }
          return named;
        };
        return [key, Array.isArray(value) ? value.map(id) : id(value)];
      }),
    );

  return [
    defineTool({
      name: 'list_workflows',
      description:
        'The workflows projects run on, oldest first: a new project gets the first. Each says how many projects run on it.',
      input: z.object({}),
      run: async () =>
        (await workflowService.listWorkflows())
          .map(w => `- ${w.name}: used by ${w.usedBy} project(s)`)
          .join('\n'),
    }),
    defineTool({
      name: 'get_workflow',
      description:
        'A workflow whole, as JSON: its columns left to right, its named agents, its nodes with their ids, settings and where each is on the canvas, the wires between them, and what is wrong with it.',
      input: z.object({workflow: workflowName}),
      run: async ({workflow}) => {
        const whole = await target(workflow);
        const problems = await workflowService.problems(whole.workflow.id);
        return JSON.stringify(
          {
            name: whole.workflow.name,
            columns: whole.columns.map(c => ({
              id: c.id,
              name: c.name,
              category: c.category,
              color: c.color,
            })),
            agents: whole.agents.map(a => ({
              id: a.id,
              name: a.name,
              agent: a.agent,
              mode: a.mode,
              model: a.model,
              effort: a.effort,
              autoCompact: a.autoCompact,
              instructions: a.instructions,
            })),
            nodes: whole.nodes.map(n => ({
              id: n.id,
              type: n.type,
              x: n.x,
              y: n.y,
              config: n.config,
            })),
            wires: whole.wires.map(w => ({
              from: w.fromNodeId,
              way:
                whole.columns.find(c => c.id === w.fromPort)?.name ??
                w.fromPort,
              to: w.toNodeId,
            })),
            problems: problems.map(p => `${p.level}: ${p.message} ${p.fix}`),
          },
          null,
          2,
        );
      },
    }),
    defineTool({
      name: 'list_node_types',
      description: `Every kind of node a workflow can have, as JSON: events start a chain, checks split it on yes or no, or by a choice, actions do one thing. Each with its ways out and its settings' defaults: Which column? has one more way out for each column in columnIds, and Which status? for each of states. After On agent finished, go on from Idle of a Which status?, so a paused or waiting agent isn't told to go on.\n\n${BY_ITSELF}`,
      input: z.object({}),
      run: () =>
        Promise.resolve(
          JSON.stringify(
            Object.values(NODE_TYPES).map(t => ({
              type: t.type,
              kind: t.kind,
              label: t.label,
              description: t.description,
              ways: t.ports,
              settings: t.defaults,
            })),
            null,
            2,
          ),
        ),
    }),
    defineTool({
      name: 'create_workflow',
      description:
        'Makes a new workflow, with a To do and a Done column and nothing else yet.',
      input: z.object({name: z.string()}),
      run: async ({name}) => {
        const made = await workflowService.createWorkflow(name);
        workflowEvents.changed(made.id);
        return `Saved "${made.name}".`;
      },
    }),
    defineTool({
      name: 'duplicate_workflow',
      description: 'Makes a copy of a workflow, under another name.',
      input: z.object({workflow: workflowName, name: z.string().optional()}),
      run: async ({workflow, name}) => {
        const copy = await workflowService.duplicateWorkflow(
          (await saved(workflow)).id,
          name,
        );
        workflowEvents.changed(copy.id);
        return `Saved "${copy.name}".`;
      },
    }),
    defineTool({
      name: 'rename_workflow',
      description: 'Renames a workflow.',
      input: z.object({workflow: workflowName, name: z.string()}),
      run: async ({workflow, name}) => {
        const found = await saved(workflow);
        await workflowService.renameWorkflow(found.id, name);
        workflowEvents.changed(found.id);
        return `Renamed "${found.name}" to "${name.trim()}".`;
      },
    }),
    defineTool({
      name: 'remove_workflow',
      description:
        "Deletes a workflow. One a project runs on can't go, nor the last one. Ask the person first.",
      input: z.object({workflow: workflowName}),
      run: async ({workflow}) => {
        const found = await saved(workflow);
        await workflowService.removeWorkflow(found.id);
        workflowEvents.changed(found.id);
        return `Removed "${found.name}".`;
      },
    }),
    defineTool({
      name: 'add_column',
      description:
        'Adds a column at the right end, started and gray unless told. position puts it elsewhere, 1 being the left end.',
      input: z.object({
        workflow: workflowName,
        name: z.string(),
        category: category.optional(),
        color: color.optional(),
        position: z.number().int().min(1).optional(),
      }),
      run: async ({workflow, name, category, color, position}) => {
        const whole = await target(workflow);
        const column = await workflowService.addColumn(whole.workflow.id, {
          name,
          category,
          color,
        });
        if (position !== undefined) {
          await workflowService.moveColumn(column.id, position);
        }
        changed(whole);
        return `Added "${column.name}".`;
      },
    }),
    defineTool({
      name: 'update_column',
      description:
        'Changes what is given of a column. position moves it, 1 being the left end.',
      input: z.object({
        workflow: workflowName,
        column: columnName,
        name: z.string().optional(),
        category: category.optional(),
        color: color.optional(),
        position: z.number().int().min(1).optional(),
      }),
      run: async ({workflow, column, position, ...edit}) => {
        const whole = await target(workflow);
        const found = columnOf(whole, column);
        await workflowService.updateColumn(found.id, edit);
        if (position !== undefined) {
          await workflowService.moveColumn(found.id, position);
        }
        changed(whole);
        return `Changed "${edit.name?.trim() ?? found.name}".`;
      },
    }),
    defineTool({
      name: 'remove_column',
      description:
        'Deletes a column. One with tasks in it stays, and so do the one new tasks start in and the done one.',
      input: z.object({workflow: workflowName, column: columnName}),
      run: async ({workflow, column}) => {
        const whole = await target(workflow);
        const found = columnOf(whole, column);
        await workflowService.removeColumn(found.id);
        changed(whole);
        return `Removed "${found.name}".`;
      },
    }),
    defineTool({
      name: 'add_named_agent',
      description:
        'Adds a named agent: a role the workflow gives work to, with one conversation per task. Claude Code in auto, unless told.',
      input: z.object({
        workflow: workflowName,
        name: z.string(),
        ...z.object(agentFields).partial().shape,
      }),
      run: async ({workflow, ...input}) => {
        const whole = await target(workflow);
        const agent = await workflowService.addAgent(whole.workflow.id, input);
        changed(whole);
        return `Added "${agent.name}".`;
      },
    }),
    defineTool({
      name: 'update_named_agent',
      description:
        'Changes what is given of a named agent. A mode, model or effort of null leaves it to Settings.',
      input: z.object({
        workflow: workflowName,
        agent_name: agentName,
        name: z.string().optional(),
        ...z.object(agentFields).partial().shape,
      }),
      run: async ({workflow, agent_name, ...edit}) => {
        const whole = await target(workflow);
        const found = agentOf(whole, agent_name);
        await workflowService.updateAgent(found.id, edit);
        changed(whole);
        return `Changed "${edit.name?.trim() ?? found.name}".`;
      },
    }),
    defineTool({
      name: 'remove_named_agent',
      description: 'Deletes a named agent.',
      input: z.object({workflow: workflowName, agent_name: agentName}),
      run: async ({workflow, agent_name}) => {
        const whole = await target(workflow);
        const found = agentOf(whole, agent_name);
        await workflowService.removeAgent(found.id);
        changed(whole);
        return `Removed "${found.name}".`;
      },
    }),
    defineTool({
      name: 'add_node',
      description: `Adds a node of a type list_node_types gives, set to its defaults and then config, at x and y; without them, right of the others. Wire it with add_wire. ${LAYOUT}`,
      input: z.object({
        workflow: workflowName,
        type: z.string(),
        config: config.optional(),
        x: x.optional(),
        y: y.optional(),
      }),
      run: async ({workflow, type, config: given, x, y}) => {
        const whole = await target(workflow);
        const after = placeAfter(whole);
        const node = await workflowService.addNode(whole.workflow.id, {
          type,
          x: x ?? after.x,
          y: y ?? after.y,
          config: idsIn(whole, given ?? {}),
        });
        changed(whole);
        return `Added ${node.type} as ${node.id} at ${node.x}, ${node.y}.`;
      },
    }),
    defineTool({
      name: 'update_node',
      description: `Changes what is given of a node: its settings, and x and y to move it. ${LAYOUT}`,
      input: z.object({
        workflow: workflowName,
        node: nodeId,
        config: config.optional(),
        x: x.optional(),
        y: y.optional(),
      }),
      run: async ({workflow, node, config: given, x, y}) => {
        const whole = await target(workflow);
        const found = nodeOf(whole, node);
        await workflowService.updateNode(found.id, {
          ...(given !== undefined && {config: idsIn(whole, given)}),
          ...(x !== undefined && {x}),
          ...(y !== undefined && {y}),
        });
        changed(whole);
        return `Changed ${found.id}.`;
      },
    }),
    defineTool({
      name: 'remove_node',
      description: 'Deletes a node with its wires.',
      input: z.object({workflow: workflowName, node: nodeId}),
      run: async ({workflow, node}) => {
        const whole = await target(workflow);
        const found = nodeOf(whole, node);
        await workflowService.removeNode(found.id);
        changed(whole);
        return `Removed ${found.id}.`;
      },
    }),
    defineTool({
      name: 'add_wire',
      description:
        "Wires a node's way out to another node. Nothing goes into an event, and a wire that can't work is refused, saying why: Moved by?, and Which column? on to or from, only follow On task moved or On before move; From agent? only On agent finished, On agent failed or On agent question; Block only On before move, which no other action may follow. A chain not wired to an event yet is wired freely.",
      input: z.object({workflow: workflowName, from: nodeId, way, to: nodeId}),
      run: async ({workflow, from, way: port, to}) => {
        const whole = await target(workflow);
        await workflowService.addWire(whole.workflow.id, {
          fromNodeId: nodeOf(whole, from).id,
          fromPort: portOf(whole, from, port),
          toNodeId: nodeOf(whole, to).id,
        });
        changed(whole);
        return `Wired ${from} (${port}) to ${to}.`;
      },
    }),
    defineTool({
      name: 'remove_wire',
      description: "Deletes the wire from a node's way out to another node.",
      input: z.object({workflow: workflowName, from: nodeId, way, to: nodeId}),
      run: async ({workflow, from, way: port, to}) => {
        const whole = await target(workflow);
        const wire = whole.wires.find(
          w =>
            w.fromNodeId === from &&
            w.fromPort === portOf(whole, from, port) &&
            w.toNodeId === to,
        );
        if (!wire) throw new WireNotFoundError(`${from} ${port} ${to}`);
        await workflowService.removeWire(wire.id);
        changed(whole);
        return `Removed the wire from ${from} (${port}) to ${to}.`;
      },
    }),
  ];
}

/** Names match whatever their case, and spaces around them. */
function same(a: string, b: string): boolean {
  return a.trim().toLowerCase() === b.trim().toLowerCase();
}

/** Where a new node goes: a column right of the rightmost, level with the top one. */
function placeAfter({nodes}: Workflow): {x: number; y: number} {
  if (nodes.length === 0) return {x: 0, y: 0};
  return {
    x: Math.max(...nodes.map(n => n.x)) + COL,
    y: Math.min(...nodes.map(n => n.y)),
  };
}
