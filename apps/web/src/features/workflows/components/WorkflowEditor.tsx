import {useNavigate} from '@tanstack/react-router';
import {
  CanvasActions,
  CanvasLayout,
  ColumnMark,
  DURATION,
  Icon,
  Inspector,
  PageTitle,
} from '@tukod/ui';
import {ReactFlowProvider} from '@xyflow/react';
import {MousePointerClick} from 'lucide-react';
import {motion} from 'motion/react';
import {useEffect, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type Workflow} from '@/lib/api';
import {
  useAddColumn,
  useAddTransition,
  useBoardTask,
  useForgetWorkflow,
  useRemoveColumn,
  useRemoveTransition,
  useRemoveWorkflow,
  useRenameWorkflow,
  useSaveBoardAsWorkflow,
  useUpdateColumn,
  useUpdateTransition,
  useWorkflow,
} from '../api/workflows';
import {nextSpot, type Picked, type Point} from '../utils/canvas';
import {CanvasContext} from './canvas-context';
import {CanvasZoom} from './CanvasZoom';
import {ColumnFields} from './ColumnFields';
import {TRIGGER_ICONS} from './TransitionEdge';
import {TransitionFields, TransitionRoute} from './TransitionFields';
import {WorkflowCanvas} from './WorkflowCanvas';
import {NameDialog, RemoveWorkflowDialog} from './WorkflowDialogs';

/** What a new column is called until it is named. */
const NEW_COLUMN = 'New column';

/** A saved workflow or a task's board: its canvas, and the inspector for what is picked on it. */
export function WorkflowEditor({workflowId}: {workflowId: string}) {
  const {data: whole} = useWorkflow(workflowId);
  // Another workflow starts with nothing picked, at its own fit.
  return <Editor key={workflowId} whole={whole} />;
}

type Asking = 'rename' | 'remove' | 'save' | null;

function Editor({whole}: {whole: Workflow}) {
  const {workflow, columns, transitions} = whole;
  const board = workflow.taskId !== null;
  const [picked, setPicked] = useState<Picked>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [freshColumn, setFreshColumn] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);
  const [asking, setAsking] = useState<Asking>(null);
  const addColumn = useAddColumn(workflow);
  const updateColumn = useUpdateColumn(workflow);
  const removeColumn = useRemoveColumn(workflow);
  const addTransition = useAddTransition(workflow);
  const removeTransition = useRemoveTransition(workflow);
  const updateTransition = useUpdateTransition(workflow);

  const column =
    picked?.kind === 'column'
      ? columns.find(c => c.id === picked.id)
      : undefined;
  const transition =
    picked?.kind === 'transition'
      ? transitions.find(t => t.id === picked.id)
      : undefined;

  const pick = setPicked;
  // A refusal to remove or rename one thing isn't about the next one picked.
  const pickedId = picked?.id;
  useEffect(() => {
    setRemoveError(null);
    setNameError(null);
  }, [pickedId]);

  /** Runs a change made on the canvas, saying why if it is refused. */
  async function attempt(work: () => Promise<unknown>): Promise<void> {
    setError(null);
    try {
      await work();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  function move(id: string, at: Point): void {
    const was = columns.find(c => c.id === id);
    if (!was || (was.x === at.x && was.y === at.y)) return;
    void attempt(() => updateColumn.mutateAsync({id, x: at.x, y: at.y}));
  }

  function connect(from: string, to: string): void {
    void attempt(async () => {
      const made = await addTransition.mutateAsync({
        workflowId: workflow.id,
        fromColumnId: from,
        toColumnId: to,
      });
      setFresh(was => new Set([...was, made.id]));
      pick({kind: 'transition', id: made.id});
    });
  }

  function addOne(): Promise<void> {
    return attempt(async () => {
      const made = await addColumn.mutateAsync({
        workflowId: workflow.id,
        name: NEW_COLUMN,
        ...nextSpot(columns),
      });
      setFreshColumn(made.id);
      pick({kind: 'column', id: made.id});
    });
  }

  /** Renames what is picked, saying why under its name if that is refused. */
  async function rename(name: string): Promise<void> {
    setNameError(null);
    try {
      if (column) await updateColumn.mutateAsync({id: column.id, name});
      if (transition) {
        await updateTransition.mutateAsync({id: transition.id, name});
      }
    } catch (e) {
      setNameError(messageOf(e));
    }
  }

  async function remove(): Promise<void> {
    setRemoveError(null);
    try {
      if (column) await removeColumn.mutateAsync({id: column.id});
      if (transition) await removeTransition.mutateAsync({id: transition.id});
      pick(null);
    } catch (e) {
      setRemoveError(messageOf(e));
    }
  }

  return (
    <ReactFlowProvider>
      <CanvasContext.Provider value={{pick}}>
        <EditorBar whole={whole} />
        <CanvasLayout
          label="Canvas"
          topLeft={
            board ? (
              // A board can't be renamed or removed: it goes with its task.
              // It can be saved as a workflow of its own.
              <CanvasActions
                board
                onAddColumn={addOne}
                onSaveAs={() => setAsking('save')}
                faded={busy}
              />
            ) : (
              <CanvasActions
                onAddColumn={addOne}
                onRename={() => setAsking('rename')}
                onRemove={() => setAsking('remove')}
                faded={busy}
              />
            )
          }
          hint={
            <p className="flex items-center gap-6 text-small text-faint">
              <Icon icon={MousePointerClick} size={12} />
              Drag from a handle to another column to add a transition
            </p>
          }
          notice={error}
          bottomRight={<CanvasZoom />}
          side={
            (column || transition) && (
              <Inspector
                // Each pick starts afresh: its name as saved, the cursor in a
                // column just added.
                key={picked?.id}
                title={column?.name ?? transition?.name ?? ''}
                onRename={rename}
                renameError={nameError}
                autoFocusTitle={
                  column !== undefined && column.id === freshColumn
                }
                mark={
                  column ? (
                    <ColumnMark color={column.color} />
                  ) : transition ? (
                    <Icon
                      icon={TRIGGER_ICONS[transition.trigger]}
                      size={16}
                      className="text-muted"
                    />
                  ) : null
                }
                subtitle={
                  transition && (
                    <TransitionRoute transition={transition} whole={whole} />
                  )
                }
                onRemove={remove}
              >
                {/* What is in it cross-fades between picks. */}
                <motion.div
                  key={picked?.id}
                  initial={{opacity: 0}}
                  animate={{opacity: 1}}
                  transition={{duration: DURATION.base}}
                  className="flex flex-col gap-20"
                >
                  {removeError && (
                    <p role="alert" className="text-small text-failed">
                      {removeError}
                    </p>
                  )}
                  {column && (
                    <ColumnFields column={column} whole={whole} onPick={pick} />
                  )}
                  {transition && (
                    <TransitionFields transition={transition} whole={whole} />
                  )}
                </motion.div>
              </Inspector>
            )
          }
        >
          <WorkflowCanvas
            whole={whole}
            picked={picked}
            onPick={pick}
            fresh={fresh}
            onMove={move}
            onConnect={connect}
            onBusyChange={setBusy}
          />
        </CanvasLayout>
        <WorkflowAsks
          whole={whole}
          asking={asking}
          onClose={() => setAsking(null)}
        />
      </CanvasContext.Provider>
    </ReactFlowProvider>
  );
}

/** The window bar: the workflow's name and what it is, or the task a board is for. */
function EditorBar({whole: {workflow}}: {whole: Workflow}) {
  const {data: task} = useBoardTask(workflow.taskId);
  if (workflow.taskId === null) {
    return (
      <ScreenBar>
        <PageTitle title={workflow.name}>
          <span className="text-small text-faint">saved workflow</span>
        </PageTitle>
      </ScreenBar>
    );
  }
  return (
    <ScreenBar>
      <PageTitle title={task ? `${task.key} ${task.title}` : workflow.name}>
        <span className="text-small text-faint">
          this task’s board, copied from {workflow.name}
        </span>
      </PageTitle>
    </ScreenBar>
  );
}

/** The questions the canvas's actions ask: a new name, whether to remove it, or a name to save a board as. */
function WorkflowAsks({
  whole: {workflow},
  asking,
  onClose,
}: {
  whole: Workflow;
  asking: Asking;
  onClose: () => void;
}) {
  const navigate = useNavigate();
  const rename = useRenameWorkflow();
  const remove = useRemoveWorkflow();
  const forget = useForgetWorkflow();
  const saveAs = useSaveBoardAsWorkflow();

  if (asking === 'rename') {
    return (
      <NameDialog
        title="Rename workflow"
        confirmLabel="Rename"
        initial={workflow.name}
        onSave={name => rename.mutateAsync({id: workflow.id, name})}
        onClose={onClose}
      />
    );
  }
  if (asking === 'remove') {
    return (
      <RemoveWorkflowDialog
        name={workflow.name}
        onClose={onClose}
        onRemove={async () => {
          await remove.mutateAsync({id: workflow.id});
          // The workflows' own page opens the first one left.
          await navigate({to: '/workflows'});
          forget(workflow.id);
        }}
      />
    );
  }
  if (asking === 'save' && workflow.taskId !== null) {
    const taskId = workflow.taskId;
    return (
      <NameDialog
        title="Save as workflow"
        confirmLabel="Save workflow"
        onSave={async name => {
          const made = await saveAs.mutateAsync({taskId, name});
          await navigate({
            to: '/workflows/$workflowId',
            params: {workflowId: made.id},
          });
        }}
        onClose={onClose}
      />
    );
  }
  return null;
}
