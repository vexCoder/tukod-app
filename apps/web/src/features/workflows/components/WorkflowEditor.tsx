import {useNavigate} from '@tanstack/react-router';
import {
  CanvasActions,
  CanvasLayout,
  DURATION,
  EditorTabs,
  FollowPicker,
  Icon,
  NodeInspector,
  PageTitle,
  ValidityChip,
} from '@tukod/ui';
import {ReactFlowProvider} from '@xyflow/react';
import {MousePointerClick} from 'lucide-react';
import {motion} from 'motion/react';
import {useEffect, useRef, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {
  type BoardWorkItem,
  messageOf,
  type NodeTypeInfo,
  type Workflow,
} from '@/lib/api';
import {
  useAddNode,
  useAddWire,
  useBoardItems,
  useBoardTask,
  useCodingAgents,
  useDuplicateWorkflow,
  useForgetWorkflow,
  useItemEvents,
  useLoopAnswer,
  useNodeTypes,
  useProblems,
  useRemoveNode,
  useRemoveWire,
  useRemoveWorkflow,
  useRenameWorkflow,
  useSaveBoardAsWorkflow,
  useUpdateNode,
  useWatchBoardItems,
  useWorkflow,
  useWorkflows,
} from '../api/workflows';
import {usePalette} from '../stores/palette';
import {workflowLine} from '../utils/bar';
import {
  descriptionOf,
  iconOf,
  infoOf,
  labelOf,
  paletteOf,
} from '../utils/catalog';
import type {Point} from '../utils/geometry';
import type {Follow} from '../utils/graph';
import {errorCount} from '../utils/problems';
import {followOf} from '../utils/run';
import {CanvasZoom} from './CanvasZoom';
import {
  type Connection,
  type Picked,
  WorkflowCanvas,
} from './canvas/WorkflowCanvas';
import {NodeFields} from './inspector/NodeFields';
import {AgentsTab} from './lists/AgentsTab';
import {ColumnsTab} from './lists/ColumnsTab';
import {ProblemsSide, RunSide} from './RunSide';
import {NameDialog, RemoveWorkflowDialog} from './WorkflowDialogs';

/** The editor's views, in the window bar. */
export type EditorTab = 'canvas' | 'columns' | 'agents';

const TABS: ReadonlyArray<{value: EditorTab; label: string}> = [
  {value: 'canvas', label: 'Canvas'},
  {value: 'columns', label: 'Columns'},
  {value: 'agents', label: 'Agents'},
];

export interface WorkflowEditorProps {
  workflowId: string;
  /** The work item followed on a task's board, by number. */
  follow?: number | null;
  onFollow?: (number: number | null) => void;
}

/**
 * A saved workflow or a task's board (handover §6): its graph on a canvas,
 * its columns and its named agents, each a tab; the inspector for the node
 * picked, what is wrong with it, or a followed work item's run.
 */
export function WorkflowEditor({
  workflowId,
  follow = null,
  onFollow,
}: WorkflowEditorProps) {
  const {data: whole} = useWorkflow(workflowId);
  const {data: types} = useNodeTypes();
  // The Send inspector and the Agents tab name things in the coding agents' words.
  useCodingAgents();
  // Another workflow starts with nothing picked, at its own fit.
  return (
    <ReactFlowProvider key={workflowId}>
      <Editor
        whole={whole}
        types={types}
        follow={follow}
        onFollow={onFollow ?? (() => {})}
      />
    </ReactFlowProvider>
  );
}

type Asking = 'rename' | 'remove' | 'save' | null;

interface EditorProps {
  whole: Workflow;
  types: readonly NodeTypeInfo[];
  follow: number | null;
  onFollow: (number: number | null) => void;
}

function Editor({whole, types, follow: followed, onFollow}: EditorProps) {
  const {workflow} = whole;
  const taskId = workflow.taskId;
  const [tab, setTab] = useState<EditorTab>('canvas');
  const [picked, setPicked] = useState<Picked>(null);
  const [showProblems, setShowProblems] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [asking, setAsking] = useState<Asking>(null);
  const [fresh, setFresh] = useState<ReadonlySet<string>>(new Set());
  const [focus, setFocus] = useState<{id: string; seq: number} | null>(null);
  const centre = useRef<(() => Point) | null>(null);
  const {data: problems = []} = useProblems(workflow.id);
  const addNode = useAddNode(workflow);
  const updateNode = useUpdateNode(workflow);
  const removeNode = useRemoveNode(workflow);
  const addWire = useAddWire(workflow);
  const removeWire = useRemoveWire(workflow);
  const groups = paletteOf(types);

  // Following a work item on a task's board.
  useWatchBoardItems(taskId);
  const {data: items = []} = useBoardItems(taskId);
  const item = items.find(i => i.number === followed);
  const {data: events} = useItemEvents(taskId, item ? item.number : null);
  const follow: Follow | null =
    item && events ? followOf(item, events, whole) : null;
  const navigate = useNavigate();
  const duplicate = useDuplicateWorkflow();

  /** Runs a change made on the canvas, saying why if it is refused. */
  async function attempt(work: () => Promise<unknown>): Promise<void> {
    setNotice(null);
    try {
      await work();
    } catch (e) {
      setNotice(messageOf(e));
    }
  }

  function add(type: string, at: Point): void {
    void attempt(async () => {
      const made = await addNode.mutateAsync({
        workflowId: workflow.id,
        type,
        ...at,
      });
      setTab('canvas');
      setShowProblems(false);
      setPicked({kind: 'node', id: made.id});
    });
  }

  const addAtCentre = (type: string) =>
    add(type, centre.current?.() ?? {x: 0, y: 0});
  // The sidebar's palette adds to this workflow while it is open.
  const setPaletteAdd = usePalette(s => s.setAdd);
  const addRef = useRef(addAtCentre);
  addRef.current = addAtCentre;
  useEffect(() => {
    setPaletteAdd(type => addRef.current(type));
    return () => setPaletteAdd(null);
  }, [setPaletteAdd]);

  function move(id: string, at: Point): void {
    void attempt(() => updateNode.mutateAsync({id, ...at}));
  }

  function connect({from, port, to}: Connection): void {
    void attempt(async () => {
      const made = await addWire.mutateAsync({
        workflowId: workflow.id,
        fromNodeId: from,
        fromPort: port,
        toNodeId: to,
      });
      setFresh(was => new Set([...was, made.id]));
    });
  }

  function remove(what: NonNullable<Picked>): void {
    void attempt(async () => {
      if (what.kind === 'node') await removeNode.mutateAsync({id: what.id});
      else await removeWire.mutateAsync({id: what.id});
      setPicked(null);
    });
  }

  const node =
    picked?.kind === 'node'
      ? whole.nodes.find(n => n.id === picked.id)
      : undefined;
  const info = node && infoOf(types, node.type);

  function pick(next: Picked): void {
    setPicked(next);
    if (next) setShowProblems(false);
  }

  let side = null;
  if (node) {
    side = (
      <NodeInspector
        // Each pick starts afresh, cross-fading in.
        key={node.id}
        kind={node.kind}
        icon={iconOf(node.type, node.kind)}
        title={labelOf(node, types)}
        description={descriptionOf(types, node.type)}
        {...(!info?.fixed && {
          onRemove: () => remove({kind: 'node', id: node.id}),
        })}
      >
        <motion.div
          initial={{opacity: 0}}
          animate={{opacity: 1}}
          transition={{duration: DURATION.fast}}
          className="flex flex-col gap-20"
        >
          <NodeFields
            node={node}
            whole={whole}
            types={types}
            follow={item ? item.number : null}
            onConfig={config =>
              attempt(() => updateNode.mutateAsync({id: node.id, config}))
            }
          />
        </motion.div>
      </NodeInspector>
    );
  } else if (showProblems) {
    side = (
      <ProblemsSide
        whole={whole}
        problems={problems}
        onOpenColumns={() => {
          setShowProblems(false);
          setTab('columns');
        }}
        onShowNode={id => {
          setTab('canvas');
          setPicked({kind: 'node', id});
          setShowProblems(false);
          setFocus(f => ({id, seq: (f?.seq ?? 0) + 1}));
        }}
      />
    );
  } else if (item && events && follow && taskId) {
    side = (
      <FollowedRun
        taskId={taskId}
        whole={whole}
        types={types}
        item={item}
        events={events}
        follow={follow}
        others={items.map(i => i.number)}
        onRefused={setNotice}
      />
    );
  }

  return (
    <>
      <EditorBar
        whole={whole}
        tab={tab}
        onTab={setTab}
        items={items}
        follow={followed}
        onFollow={onFollow}
      />
      {tab === 'canvas' && (
        <CanvasLayout
          label="Canvas"
          topLeft={
            workflow.taskId === null ? (
              <CanvasActions
                groups={groups}
                onAddNode={addAtCentre}
                onRename={() => setAsking('rename')}
                onDuplicate={() =>
                  attempt(async () => {
                    const made = await duplicate.mutateAsync({
                      id: workflow.id,
                    });
                    await navigate({
                      to: '/workflows/$workflowId',
                      params: {workflowId: made.id},
                    });
                  })
                }
                onRemove={() => setAsking('remove')}
                faded={busy}
              />
            ) : (
              // A board goes with its task: it is saved as a workflow of its own.
              <CanvasActions
                board
                groups={groups}
                onAddNode={addAtCentre}
                onSaveAs={() => setAsking('save')}
                faded={busy}
              />
            )
          }
          hint={
            <p className="flex items-center gap-6 text-small text-faint">
              <Icon icon={MousePointerClick} size={12} />
              Drag from a way out onto another node to wire them
            </p>
          }
          notice={notice}
          bottomRight={<CanvasZoom />}
          side={side}
        >
          <WorkflowCanvas
            whole={whole}
            types={types}
            problems={problems}
            follow={follow}
            picked={picked}
            onPick={pick}
            fresh={fresh}
            onMove={move}
            onConnect={connect}
            onDrop={add}
            onRemove={remove}
            onBusyChange={setBusy}
            centre={centre}
            focus={focus}
          />
          <div className="absolute top-16 right-16 z-10">
            <ValidityChip
              problems={errorCount(problems)}
              open={showProblems && !node}
              onToggle={() => {
                const opening = !showProblems || node !== undefined;
                setPicked(null);
                setShowProblems(opening);
              }}
            />
          </div>
        </CanvasLayout>
      )}
      {tab === 'columns' && <ColumnsTab whole={whole} />}
      {tab === 'agents' && (
        <AgentsTab whole={whole} follow={item ? item.number : null} />
      )}
      <WorkflowAsks
        whole={whole}
        asking={asking}
        onClose={() => setAsking(null)}
      />
    </>
  );
}

/** A followed item's run, asking whether its stopped loop goes on. */
function FollowedRun({
  taskId,
  onRefused,
  ...run
}: Omit<Parameters<typeof RunSide>[0], 'onKeepGoing' | 'onStopHere'> & {
  taskId: string;
  onRefused: (message: string) => void;
}) {
  const {keepGoing, stopHere} = useLoopAnswer(taskId);
  const answer = (mutate: typeof keepGoing.mutateAsync) => () =>
    mutate({taskId, number: run.item.number}).catch(e =>
      onRefused(messageOf(e)),
    );
  return (
    <RunSide
      {...run}
      onKeepGoing={answer(keepGoing.mutateAsync)}
      onStopHere={answer(stopHere.mutateAsync)}
    />
  );
}

/** The window bar: the workflow's name and what it is, its tabs, and on a board, the work item followed. */
function EditorBar({
  whole: {workflow},
  tab,
  onTab,
  items,
  follow,
  onFollow,
}: {
  whole: Workflow;
  tab: EditorTab;
  onTab: (tab: EditorTab) => void;
  items: readonly BoardWorkItem[];
  follow: number | null;
  onFollow: (number: number | null) => void;
}) {
  const {data: task} = useBoardTask(workflow.taskId);
  const {data: saved} = useWorkflows();
  const board = workflow.taskId !== null;
  return (
    <ScreenBar
      cells={
        board ? (
          <div className="flex items-center pr-12">
            <FollowPicker
              items={items.map(i => ({number: i.number, title: i.title}))}
              value={follow}
              onValueChange={onFollow}
            />
          </div>
        ) : undefined
      }
    >
      <PageTitle
        title={board && task ? `${task.key} ${task.title}` : workflow.name}
      >
        <span className="text-small text-faint">
          {workflowLine(workflow, saved)}
        </span>
        <EditorTabs tabs={TABS} value={tab} onValueChange={onTab} />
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
