// A temporary workflow canvas: the saved workflows tasks pick from, their
// columns and the transitions between them. Every change is saved as it is
// made; the real UI replaces this.
import {
  Background,
  Controls,
  Handle,
  Position,
  ReactFlow,
  useEdgesState,
  useNodesState,
  type NodeProps,
  type NodeTypes,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {useEffect, useState} from 'react';
import {
  messageOf,
  type Api,
  type Column,
  type Transition,
  type Workflow,
  type WorkflowAction,
  type WorkflowSummary,
} from './api';
import {
  BACK,
  COLUMN_COLORS,
  COLUMN_SESSIONS,
  FILL_INS,
  actionOf,
  actionText,
  canConnect,
  edgesFrom,
  nextSpot,
  nodesFrom,
  actionTypesFor,
  fieldsOf,
  hexOf,
  type ActionField,
  type ActionType,
  type ColumnColor,
  type ColumnNode,
  type ColumnSession,
  type TransitionEdge,
} from './workflow';

function ColumnView({data: {column}, selected}: NodeProps<ColumnNode>) {
  return (
    <div
      className={`workflow-column ${column.kind}${selected ? ' selected' : ''}`}
      style={{borderTop: `4px solid ${hexOf(column.color)}`}}
    >
      <Handle type="target" position={Position.Left} />
      <Handle
        type="target"
        id={BACK}
        position={Position.Bottom}
        style={{left: '30%'}}
      />
      <strong>{column.name}</strong>
      <span className="kind">
        {column.kind === 'agent' ? 'Agent' : 'Manual'} · {column.category}
      </span>
      <Handle type="source" position={Position.Right} />
      <Handle
        type="source"
        id={BACK}
        position={Position.Bottom}
        style={{left: '70%'}}
      />
    </div>
  );
}

const nodeTypes = {column: ColumnView} as NodeTypes;

const triggers: Array<[Transition['trigger'], string]> = [
  ['manual', 'You move it'],
  ['agent_finished', 'The agent, when it is done'],
  ['auto', 'tukod, at once'],
];

const categories: Array<[Column['category'], string]> = [
  ['unstarted', 'Not started'],
  ['started', 'Started'],
  ['done', 'Done'],
];

/** What is picked on the canvas: a column or a transition. */
type Picked = {kind: 'column' | 'transition'; id: string} | null;

export function WorkflowCanvas({api}: {api: Api}) {
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
  const [workflow, setWorkflow] = useState<Workflow | null>(null);
  const [nodes, setNodes, onNodesChange] = useNodesState<ColumnNode>([]);
  const [edges, setEdges, onEdgesChange] = useEdgesState<TransitionEdge>([]);
  const [picked, setPicked] = useState<Picked>(null);
  const [newName, setNewName] = useState('');
  const [error, setError] = useState<string | null>(null);

  /** Reloads the saved workflows, and the one shown: `id`, or the first. */
  async function load(id = workflow?.workflow.id): Promise<void> {
    const saved = await api.workflows.listWorkflows.query();
    setWorkflows(saved);
    const shown = saved.find(w => w.id === id) ?? saved[0];
    const whole = shown
      ? await api.workflows.getWorkflow.query({id: shown.id})
      : null;
    setWorkflow(whole);
    setNodes(nodesFrom(whole?.columns ?? []));
    setEdges(edgesFrom(whole?.transitions ?? []));
  }

  /** Saves a change, then reloads; a refusal is shown. */
  async function save(work: () => Promise<unknown>, id?: string) {
    setError(null);
    try {
      await work();
      await load(id);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  // The api never changes while this is shown.
  useEffect(() => {
    load().catch((e: unknown) => setError(messageOf(e)));
  }, []);

  const workflowId = workflow?.workflow.id;
  const column =
    picked?.kind === 'column'
      ? workflow?.columns.find(c => c.id === picked.id)
      : undefined;
  const transition =
    picked?.kind === 'transition'
      ? workflow?.transitions.find(t => t.id === picked.id)
      : undefined;
  const columns = api.workflows.columns;
  const transitions = api.workflows.transitions;

  function addColumn(kind: Column['kind']) {
    if (!workflowId) return;
    const {x, y} = nextSpot(workflow?.columns ?? []);
    void save(() =>
      columns.addColumn.mutate({
        workflowId,
        name: kind === 'agent' ? 'Agent column' : 'Manual column',
        kind,
        x,
        y,
      }),
    );
  }

  return (
    <section aria-label="Workflow">
      <h2>Workflows</h2>
      <p className="path">
        A new task's board is a copy of the first one, unless it picks another.
        Changes here are saved at once, and leave the boards already made.
      </p>
      {error && <p role="alert">{error}</p>}
      <div className="actions">
        <select
          aria-label="Workflow"
          value={workflowId ?? ''}
          onChange={e => {
            setPicked(null);
            void save(() => Promise.resolve(), e.target.value);
          }}
        >
          {workflows.map(w => (
            <option key={w.id} value={w.id}>
              {w.name}
            </option>
          ))}
        </select>
        <input
          aria-label="New workflow's name"
          placeholder="New workflow"
          value={newName}
          onChange={e => setNewName(e.target.value)}
        />
        <button
          type="button"
          onClick={() =>
            void save(async () => {
              const made = await api.workflows.createWorkflow.mutate({
                name: newName,
              });
              setNewName('');
              setPicked(null);
              await load(made.id);
            })
          }
        >
          Add workflow
        </button>
        {workflowId && (
          <>
            <button type="button" onClick={() => addColumn('agent')}>
              Add agent column
            </button>
            <button type="button" onClick={() => addColumn('manual')}>
              Add manual column
            </button>
            <button
              type="button"
              className="danger"
              onClick={() =>
                void save(() =>
                  api.workflows.removeWorkflow.mutate({id: workflowId}),
                )
              }
            >
              Remove workflow
            </button>
          </>
        )}
      </div>
      {workflow && (
        <label className="row-form">
          Name
          <input
            key={`${workflow.workflow.id}-${workflow.workflow.name}`}
            defaultValue={workflow.workflow.name}
            onBlur={e => {
              if (e.target.value === workflow.workflow.name) return;
              void save(() =>
                api.workflows.renameWorkflow.mutate({
                  id: workflow.workflow.id,
                  name: e.target.value,
                }),
              );
            }}
          />
        </label>
      )}
      <div className="workflow-canvas">
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onNodeClick={(_, node) => setPicked({kind: 'column', id: node.id})}
          onEdgeClick={(_, edge) =>
            setPicked({kind: 'transition', id: edge.id})
          }
          onPaneClick={() => setPicked(null)}
          onNodeDragStop={(_, node) =>
            void save(() =>
              columns.updateColumn.mutate({
                id: node.id,
                x: node.position.x,
                y: node.position.y,
              }),
            )
          }
          onConnect={({source, target}) => {
            if (!workflowId) return;
            if (!canConnect(workflow?.transitions ?? [], source, target)) {
              return;
            }
            void save(() =>
              transitions.addTransition.mutate({
                workflowId,
                fromColumnId: source,
                toColumnId: target,
              }),
            );
          }}
          fitView
          // An empty workflow would otherwise start zoomed all the way in.
          fitViewOptions={{maxZoom: 1}}
        >
          <Background />
          <Controls />
        </ReactFlow>
      </div>

      {column && (
        <form
          // Its fields start over from what is saved each time it changes.
          key={`${column.id}-${column.updatedAt.getTime()}`}
          className="row-form"
          aria-label="Column"
          onSubmit={e => e.preventDefault()}
        >
          <label>
            Name
            <input
              defaultValue={column.name}
              onBlur={e =>
                void save(() =>
                  columns.updateColumn.mutate({
                    id: column.id,
                    name: e.target.value,
                  }),
                )
              }
            />
          </label>
          <label>
            Worked by
            <select
              value={column.kind}
              onChange={e =>
                void save(() =>
                  columns.updateColumn.mutate({
                    id: column.id,
                    kind: e.target.value as Column['kind'],
                  }),
                )
              }
            >
              <option value="agent">An agent</option>
              <option value="manual">You</option>
            </select>
          </label>
          <label>
            Counts as
            <select
              value={column.category}
              onChange={e =>
                void save(() =>
                  columns.updateColumn.mutate({
                    id: column.id,
                    category: e.target.value as Column['category'],
                  }),
                )
              }
            >
              {categories.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Colour
            <select
              value={column.color}
              onChange={e =>
                void save(() =>
                  columns.updateColumn.mutate({
                    id: column.id,
                    color: e.target.value as ColumnColor,
                  }),
                )
              }
            >
              {COLUMN_COLORS.map(({value, label}) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          {column.kind === 'agent' && (
            <>
              <label>
                Prompt
                <textarea
                  defaultValue={column.prompt}
                  placeholder="What the agent does while a work item is here"
                  onBlur={e =>
                    void save(() =>
                      columns.updateColumn.mutate({
                        id: column.id,
                        prompt: e.target.value,
                      }),
                    )
                  }
                />
              </label>
              <label>
                <input
                  type="checkbox"
                  checked={column.canEdit}
                  onChange={e =>
                    void save(() =>
                      columns.updateColumn.mutate({
                        id: column.id,
                        canEdit: e.target.checked,
                      }),
                    )
                  }
                />
                The agent can change the code
              </label>
              <label>
                Session
                <select
                  value={column.session}
                  onChange={e =>
                    void save(() =>
                      columns.updateColumn.mutate({
                        id: column.id,
                        session: e.target.value as ColumnSession,
                      }),
                    )
                  }
                >
                  {COLUMN_SESSIONS.map(s => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              </label>
            </>
          )}
          <ActionsField
            label="When a work item comes in"
            gates={false}
            actions={column.onEnter}
            onChange={onEnter =>
              void save(() =>
                columns.updateColumn.mutate({id: column.id, onEnter}),
              )
            }
          />
          <ActionsField
            label="When a work item leaves"
            gates
            actions={column.onLeave}
            onChange={onLeave =>
              void save(() =>
                columns.updateColumn.mutate({id: column.id, onLeave}),
              )
            }
          />
          <button
            type="button"
            className="danger"
            onClick={() => {
              setPicked(null);
              void save(() => columns.removeColumn.mutate({id: column.id}));
            }}
          >
            Remove column
          </button>
        </form>
      )}

      {transition && (
        <form
          key={`${transition.id}-${transition.updatedAt.getTime()}`}
          className="row-form"
          aria-label="Transition"
          onSubmit={e => e.preventDefault()}
        >
          <label>
            Name
            <input
              defaultValue={transition.name}
              onBlur={e =>
                void save(() =>
                  transitions.updateTransition.mutate({
                    id: transition.id,
                    name: e.target.value,
                  }),
                )
              }
            />
          </label>
          <label>
            Moved by
            <select
              value={transition.trigger}
              onChange={e =>
                void save(() =>
                  transitions.updateTransition.mutate({
                    id: transition.id,
                    trigger: e.target.value as Transition['trigger'],
                  }),
                )
              }
            >
              {triggers.map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label>
            Prompt
            <textarea
              defaultValue={transition.prompt}
              placeholder="What the agent is told on the move"
              onBlur={e =>
                void save(() =>
                  transitions.updateTransition.mutate({
                    id: transition.id,
                    prompt: e.target.value,
                  }),
                )
              }
            />
          </label>
          <label>
            Form
            <input
              defaultValue={transition.formLabel ?? ''}
              placeholder="What the person fills in, like What to fix"
              onBlur={e =>
                void save(() =>
                  transitions.updateTransition.mutate({
                    id: transition.id,
                    formLabel: e.target.value,
                  }),
                )
              }
            />
          </label>
          <ActionsField
            label="Checks, before it moves"
            gates
            actions={transition.before}
            onChange={before =>
              void save(() =>
                transitions.updateTransition.mutate({
                  id: transition.id,
                  before,
                }),
              )
            }
          />
          <ActionsField
            label="After it moves"
            gates={false}
            actions={transition.after}
            onChange={after =>
              void save(() =>
                transitions.updateTransition.mutate({
                  id: transition.id,
                  after,
                }),
              )
            }
          />
          <button
            type="button"
            className="danger"
            onClick={() => {
              setPicked(null);
              void save(() =>
                transitions.removeTransition.mutate({id: transition.id}),
              );
            }}
          >
            Remove transition
          </button>
        </form>
      )}
    </section>
  );
}

/** What each action field asks for, with an example. */
const FIELDS: Record<ActionField, {label: string; placeholder: string}> = {
  text: {label: 'what to say', placeholder: 'What to tell the agent'},
  command: {label: 'command', placeholder: 'None runs nothing'},
};

/**
 * A list of actions, in the order they run, to add to and take from. Gates
 * are offered only where a move can still be refused.
 */
function ActionsField({
  label,
  gates,
  actions,
  onChange,
}: {
  label: string;
  gates: boolean;
  actions: WorkflowAction[];
  onChange: (actions: WorkflowAction[]) => void;
}) {
  const [type, setType] = useState<ActionType>('approve');
  const [values, setValues] = useState<Partial<Record<ActionField, string>>>(
    {},
  );
  const fields = fieldsOf(type);
  const action = actionOf(type, values);

  return (
    <fieldset>
      <legend>{label}</legend>
      <ol>
        {actions.map((a, at) => (
          <li key={at}>
            {actionText(a)}{' '}
            <button
              type="button"
              className="link"
              onClick={() => onChange(actions.filter((_, i) => i !== at))}
            >
              Remove
            </button>
          </li>
        ))}
      </ol>
      <select
        aria-label={`${label}: action`}
        value={type}
        onChange={e => {
          setType(e.target.value as ActionType);
          setValues({});
        }}
      >
        {actionTypesFor(gates).map(a => (
          <option key={a.type} value={a.type}>
            {a.label}
          </option>
        ))}
      </select>
      {fields.map(field => (
        <input
          key={field}
          aria-label={`${label}: ${FIELDS[field].label}`}
          value={values[field] ?? ''}
          placeholder={FIELDS[field].placeholder}
          onChange={e => setValues({...values, [field]: e.target.value})}
        />
      ))}
      <button
        type="button"
        disabled={action === null}
        onClick={() => {
          if (!action) return;
          onChange([...actions, action]);
          setValues({});
        }}
      >
        Add
      </button>
      {fields.length > 0 && (
        <p className="path">Fill-ins: {FILL_INS.join(' ')}</p>
      )}
    </fieldset>
  );
}
