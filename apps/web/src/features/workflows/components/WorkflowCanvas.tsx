import {
  ConnectionMode,
  ReactFlow,
  type Connection,
  type EdgeTypes,
  type NodeTypes,
  type OnEdgesChange,
  type OnMove,
  type OnNodesChange,
  useViewport,
} from '@xyflow/react';
import {DotGrid} from '@tukod/ui';
import '@xyflow/react/dist/base.css';
import {
  type CSSProperties,
  type Dispatch,
  type SetStateAction,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {Workflow} from '@/lib/api';
import {
  canConnect,
  edgesFrom,
  nodesFrom,
  snap,
  type ColumnNode as ColumnNodeType,
  type Picked,
  type Point,
  type TransitionEdge as TransitionEdgeType,
  MIN_ZOOM,
} from '../utils/canvas';
import {useFit} from '../hooks/use-fit';
import {ColumnNode} from './ColumnNode';
import {TransitionEdge} from './TransitionEdge';

const NODE_TYPES = {column: ColumnNode} satisfies NodeTypes;
const EDGE_TYPES = {transition: TransitionEdge} satisfies EdgeTypes;

/** A card let go glides onto the grid; while held it follows the pointer. */
const NODE_CLASS =
  'outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent transition-transform duration-180 ease-out [&.dragging]:transition-none';

// React Flow's own colours, set to the theme's.
const THEME = {
  '--xy-background-color': 'var(--color-app)',
} as CSSProperties;

export interface WorkflowCanvasProps {
  whole: Workflow;
  picked: Picked;
  onPick: Dispatch<SetStateAction<Picked>>;
  /** Transitions just made, which draw themselves in. */
  fresh: ReadonlySet<string>;
  /** A column was moved to here. */
  onMove: (id: string, at: Point) => void;
  /** A transition was drawn from one column to another. */
  onConnect: (from: string, to: string) => void;
  /** Something is being dragged on the canvas, or no longer. */
  onBusyChange: (busy: boolean) => void;
}

/**
 * The workflow's columns as cards and its transitions as curves, on a canvas
 * that pans and zooms. A card is picked by clicking it, moved by dragging
 * it, and joined to another by dragging from one of its handles.
 */
export function WorkflowCanvas({
  whole,
  picked,
  onPick,
  fresh,
  onMove,
  onConnect,
  onBusyChange,
}: WorkflowCanvasProps) {
  const [nodes, setNodes] = useState(() => nodesFrom(whole.columns));
  useEffect(() => {
    setNodes(drawn => nodesFrom(whole.columns, drawn));
  }, [whole.columns]);
  const dragging = useRef(false);
  // It opens fitted to the workflow, once React Flow has measured itself.
  const fit = useFit();
  useEffect(() => {
    void fit();
    // Only as it opens; later the person pans and zooms it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const shown = useMemo(
    () =>
      nodes.map(node => ({
        ...node,
        selected: picked?.kind === 'column' && picked.id === node.id,
        className: NODE_CLASS,
      })),
    [nodes, picked],
  );
  const edges = useMemo(
    () => edgesFrom(whole.transitions, picked, fresh),
    [whole.transitions, picked, fresh],
  );

  const onNodesChange: OnNodesChange<ColumnNodeType> = changes => {
    for (const change of changes.getByType('select')) {
      onPick(was =>
        change.selected
          ? {kind: 'column', id: change.id}
          : was?.kind === 'column' && was.id === change.id
            ? null
            : was,
      );
    }
    // Moved with the arrow keys: kept where it went.
    for (const change of changes.getByType('position')) {
      if (!dragging.current && !change.dragging && change.position) {
        onMove(change.id, change.position);
      }
    }
    setNodes(drawn => changes.applyTo(drawn));
  };

  const onEdgesChange: OnEdgesChange<TransitionEdgeType> = changes => {
    for (const change of changes.getByType('select')) {
      onPick(was =>
        change.selected
          ? {kind: 'transition', id: change.id}
          : was?.kind === 'transition' && was.id === change.id
            ? null
            : was,
      );
    }
  };

  /** Dragging the canvas itself, not wheeling it. */
  const onMoveStart: OnMove = event => {
    if (event instanceof MouseEvent && !(event instanceof WheelEvent)) {
      onBusyChange(true);
    }
  };

  return (
    <ReactFlow<ColumnNodeType, TransitionEdgeType>
      nodes={shown}
      edges={edges}
      nodeTypes={NODE_TYPES}
      edgeTypes={EDGE_TYPES}
      onNodesChange={onNodesChange}
      onEdgesChange={onEdgesChange}
      onNodeDragStart={() => {
        dragging.current = true;
        onBusyChange(true);
      }}
      onNodeDragStop={(_, node) => {
        dragging.current = false;
        onBusyChange(false);
        const at = snap(node.position);
        setNodes(drawn =>
          drawn.map(n => (n.id === node.id ? {...n, position: at} : n)),
        );
        onMove(node.id, at);
      }}
      isValidConnection={(c: ColumnConnection) =>
        canConnect(whole.transitions, c.source, c.target)
      }
      onConnect={c => onConnect(c.source, c.target)}
      onConnectStart={() => onBusyChange(true)}
      onConnectEnd={() => onBusyChange(false)}
      onMoveStart={onMoveStart}
      onMoveEnd={() => onBusyChange(false)}
      connectionMode={ConnectionMode.Strict}
      connectionLineStyle={{stroke: 'var(--color-accent)', strokeWidth: 1.5}}
      selectNodesOnDrag={false}
      // Lifting a picked card would lift its curves over every pill.
      elevateNodesOnSelect={false}
      selectionKeyCode={null}
      multiSelectionKeyCode={null}
      deleteKeyCode={null}
      edgesFocusable={false}
      zoomOnDoubleClick={false}
      defaultViewport={{x: 40, y: 220, zoom: 1}}
      minZoom={MIN_ZOOM}
      maxZoom={2}
      proOptions={{hideAttribution: true}}
      forceColorMode="dark"
      style={THEME}
    >
      <CanvasDots />
    </ReactFlow>
  );
}

type ColumnConnection = Pick<Connection, 'source' | 'target'>;

/**
 * The editor's faint dot canvas, as the design's 12px tile draws it, moving
 * with every pan and zoom; dots near the pointer brighten a little (React
 * Bits' Dot Grid).
 */
function CanvasDots() {
  const {x, y, zoom} = useViewport();
  return (
    <DotGrid
      gap={12}
      size={1}
      reach={90}
      view={{x, y, zoom}}
      className="-z-1 bg-app"
    />
  );
}
