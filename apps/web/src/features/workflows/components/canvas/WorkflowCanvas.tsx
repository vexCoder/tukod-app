import {DotGrid, NODE_DRAG_TYPE} from '@tukod/ui';
import {
  ConnectionMode,
  type EdgeTypes,
  type NodeTypes,
  type OnEdgesChange,
  type OnMove,
  type OnNodesChange,
  ReactFlow,
  useConnection,
  useReactFlow,
  useViewport,
} from '@xyflow/react';
import '@xyflow/react/dist/base.css';
import {
  type CSSProperties,
  type DragEvent,
  type RefObject,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  NodePort,
  NodeTypeInfo,
  RefusedWire,
  Workflow,
  WorkflowProblem,
} from '@/lib/api';
import {useFit} from '../../hooks/use-fit';
import {
  MIN_ZOOM,
  NODE,
  type Point,
  snap,
  stepTowards,
} from '../../utils/geometry';
import {
  type FiresEdge as FiresEdgeType,
  firesFrom,
  type GraphNode,
  nodesFrom,
  type WireEdge as WireEdgeType,
  whyNot,
  wiresFrom,
  withPull,
} from '../../utils/graph';
import {FiresEdge} from './FiresEdge';
import {NodeView} from './NodeView';
import {WireEdge} from './WireEdge';

const NODE_TYPES = {graph: NodeView} satisfies NodeTypes;
const EDGE_TYPES = {wire: WireEdge, fires: FiresEdge} satisfies EdgeTypes;

/** A node let go glides onto the grid; while held it follows the pointer. */
const NODE_CLASS =
  'outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink transition-transform duration-180 ease-out [&.dragging]:transition-none';

// React Flow's own colours, set to the theme's.
const THEME = {'--xy-background-color': 'var(--color-app)'} as CSSProperties;

/** What is picked on the canvas: a node or a wire, by id. */
export type Picked = {kind: 'node' | 'wire'; id: string} | null;

/** A wire drawn from a node's way out to another node. */
export interface Connection {
  from: string;
  port: NodePort;
  to: string;
}

export interface WorkflowCanvasProps {
  whole: Workflow;
  types: readonly NodeTypeInfo[];
  problems: readonly WorkflowProblem[];
  /** The wires that can't be, so a pulled one shows where it can't go. */
  refused?: readonly RefusedWire[];
  picked: Picked;
  onPick: (picked: Picked) => void;
  /** Wires just made, which draw themselves in. */
  fresh?: ReadonlySet<string>;
  /** A node was moved to here, on the grid. */
  onMove: (id: string, at: Point) => void;
  /** A wire was drawn from a way out onto a node. */
  onConnect: (connection: Connection) => void;
  /** A node from the palette was let go here: its top left, on the grid. */
  onDrop: (type: string, at: Point) => void;
  /** Delete was pressed with a node or a wire picked. */
  onRemove: (picked: NonNullable<Picked>) => void;
  /** Something is being dragged on the canvas, or no longer. */
  onBusyChange?: (busy: boolean) => void;
  /** Filled with where a new node goes when none is dragged in: the middle of the view. */
  centre?: RefObject<(() => Point) | null>;
  /** Glides to this node when it changes, as Show it on the canvas asks. */
  focus?: {id: string; seq: number} | null;
}

const NO_REFUSALS: readonly RefusedWire[] = [];

/** A dragged-in node sits under the pointer by its head. */
const GRAB = {x: NODE.width / 2, y: 14} as const;

/**
 * The workflow's graph on a canvas that pans and zooms (handover §6, The
 * canvas): its nodes are dragged to move, wired by dragging from a way out
 * onto another node, picked by clicking, and removed with Delete.
 */
export function WorkflowCanvas({
  whole,
  types,
  problems,
  refused = NO_REFUSALS,
  picked,
  onPick,
  fresh,
  onMove,
  onConnect,
  onDrop,
  onRemove,
  onBusyChange,
  centre,
  focus,
}: WorkflowCanvasProps) {
  const {screenToFlowPosition, setCenter, getInternalNode} = useReactFlow();
  const box = useRef<HTMLDivElement>(null);
  // React Flow says what is picked before what no longer is, so a pick is
  // compared with the last one made, not the last one drawn.
  const latest = useRef(picked);
  useEffect(() => {
    latest.current = picked;
  }, [picked]);
  const pick = (next: NonNullable<Picked>) => {
    latest.current = next;
    onPick(next);
  };
  const unpick = ({kind, id}: NonNullable<Picked>) => {
    if (latest.current?.kind !== kind || latest.current.id !== id) return;
    latest.current = null;
    onPick(null);
  };
  const [nodes, setNodes] = useState(() => nodesFrom(whole, types, problems));
  useEffect(() => {
    setNodes(drawn => nodesFrom(whole, types, problems, drawn));
  }, [whole, types, problems]);
  const dragging = useRef(false);

  // It opens fitted to the graph, once React Flow has measured itself.
  const fit = useFit();
  useEffect(() => {
    void fit();
    // Only as it opens; later the person pans and zooms it.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Where a node added from the palette's click or + Node goes.
  useEffect(() => {
    if (!centre) return;
    centre.current = () => {
      const at = box.current?.getBoundingClientRect();
      if (!at) return {x: 0, y: 0};
      const middle = screenToFlowPosition({
        x: at.left + at.width / 2,
        y: at.top + at.height / 2,
      });
      return snap({x: middle.x - GRAB.x, y: middle.y - GRAB.y});
    };
    return () => {
      centre.current = null;
    };
  }, [centre, screenToFlowPosition]);

  // Show it on the canvas: glide to the node, as Fit glides.
  useEffect(() => {
    if (!focus) return;
    const node = getInternalNode(focus.id);
    if (!node) return;
    const {x, y} = node.internals.positionAbsolute;
    void setCenter(
      x + (node.measured.width ?? NODE.width) / 2,
      y + (node.measured.height ?? NODE.height) / 2,
      {zoom: 1, duration: 260},
    );
  }, [focus, getInternalNode, setCenter]);

  const from = useConnection(c => c.fromNode?.id ?? null);
  const over = useConnection(c => c.toNode?.id ?? null);
  const pull = useMemo(
    () => (from === null ? null : {from, over}),
    [from, over],
  );
  const shown = useMemo(
    () =>
      withPull(nodes, refused, pull).map(node => ({
        ...node,
        selected: picked?.kind === 'node' && picked.id === node.id,
        className: NODE_CLASS,
      })),
    [nodes, refused, pull, picked],
  );
  const edges = useMemo<Array<WireEdgeType | FiresEdgeType>>(
    () => [
      ...firesFrom(whole, picked?.kind === 'node' ? picked.id : null),
      ...wiresFrom(whole, refused).map(edge => ({
        ...edge,
        selected: picked?.kind === 'wire' && picked.id === edge.id,
        data: {...edge.data, fresh: fresh?.has(edge.id) ?? false},
      })),
    ],
    [whole, refused, picked, fresh],
  );

  const onNodesChange: OnNodesChange<GraphNode> = changes => {
    for (const change of changes) {
      if (change.type !== 'select') continue;
      if (change.selected) pick({kind: 'node', id: change.id});
      else unpick({kind: 'node', id: change.id});
    }
    // Moved with the arrow keys: a grid step at a time, kept where it went.
    const nudged = new Map<string, Point>();
    for (const change of changes) {
      if (change.type !== 'position') continue;
      const was = whole.nodes.find(n => n.id === change.id);
      if (!dragging.current && !change.dragging && change.position && was) {
        const at = stepTowards(was, change.position);
        nudged.set(change.id, at);
        onMove(change.id, at);
      }
    }
    setNodes(drawn => {
      let next = drawn.map(n => {
        const at = nudged.get(n.id);
        return at ? {...n, position: at} : n;
      });
      for (const change of changes) {
        if (nudged.has(change.id)) continue;
        if (change.type === 'dimensions' && change.dimensions) {
          next = next.map(n =>
            n.id === change.id ? {...n, measured: change.dimensions} : n,
          );
        }
        if (change.type === 'position' && change.position) {
          next = next.map(n =>
            n.id === change.id
              ? {
                  ...n,
                  position: change.position!,
                  dragging: change.dragging ?? false,
                }
              : n,
          );
        }
      }
      return next;
    });
  };

  const onEdgesChange: OnEdgesChange<
    WireEdgeType | FiresEdgeType
  > = changes => {
    for (const change of changes) {
      if (change.type !== 'select') continue;
      if (change.selected) pick({kind: 'wire', id: change.id});
      else unpick({kind: 'wire', id: change.id});
    }
  };

  /** Dragging the canvas itself, not wheeling it. */
  const onMoveStart: OnMove = event => {
    if (event instanceof MouseEvent && !(event instanceof WheelEvent)) {
      onBusyChange?.(true);
    }
  };

  const dragOver = (event: DragEvent) => {
    if (!event.dataTransfer.types.includes(NODE_DRAG_TYPE)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = 'copy';
  };
  const drop = (event: DragEvent) => {
    const type = event.dataTransfer.getData(NODE_DRAG_TYPE);
    if (!type) return;
    event.preventDefault();
    const at = screenToFlowPosition({x: event.clientX, y: event.clientY});
    onDrop(type, snap({x: at.x - GRAB.x, y: at.y - GRAB.y}));
  };

  return (
    <div ref={box} className="size-full" onDragOver={dragOver} onDrop={drop}>
      <ReactFlow<GraphNode, WireEdgeType | FiresEdgeType>
        nodes={shown}
        edges={edges}
        nodeTypes={NODE_TYPES}
        edgeTypes={EDGE_TYPES}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onNodeDragStart={() => {
          dragging.current = true;
          onBusyChange?.(true);
        }}
        onNodeDragStop={(_, node) => {
          dragging.current = false;
          onBusyChange?.(false);
          const at = snap(node.position);
          setNodes(drawn =>
            drawn.map(n =>
              n.id === node.id ? {...n, position: at, dragging: false} : n,
            ),
          );
          const was = whole.nodes.find(n => n.id === node.id);
          if (was && (was.x !== at.x || was.y !== at.y)) onMove(node.id, at);
        }}
        // Every drop goes to the API, which says why it refuses one.
        isValidConnection={() => true}
        onConnect={c => {
          if (c.sourceHandle === null || c.sourceHandle === undefined) return;
          onConnect({
            from: c.source,
            port: c.sourceHandle,
            to: c.target,
          });
        }}
        onConnectStart={() => onBusyChange?.(true)}
        onConnectEnd={() => onBusyChange?.(false)}
        onMoveStart={onMoveStart}
        onMoveEnd={() => onBusyChange?.(false)}
        deleteKeyCode={['Delete', 'Backspace']}
        onBeforeDelete={async ({nodes: going, edges: cut}) => {
          const [node] = going;
          const wire = cut.find(e => e.type === 'wire' && e.selected);
          if (node) onRemove({kind: 'node', id: node.id});
          else if (wire) onRemove({kind: 'wire', id: wire.id});
          // The canvas shows what the API removes; it removes nothing itself.
          return false;
        }}
        connectionMode={ConnectionMode.Strict}
        connectionRadius={24}
        connectionLineStyle={{
          stroke:
            pull && whyNot(refused, pull.from, pull.over)
              ? 'var(--color-failed)'
              : 'var(--color-accent)',
          strokeWidth: 1.5,
        }}
        selectNodesOnDrag={false}
        elevateNodesOnSelect={false}
        selectionKeyCode={null}
        multiSelectionKeyCode={null}
        zoomOnDoubleClick={false}
        defaultViewport={{x: 40, y: 80, zoom: 1}}
        minZoom={MIN_ZOOM}
        maxZoom={2}
        proOptions={{hideAttribution: true}}
        forceColorMode="dark"
        style={THEME}
      >
        <CanvasDots />
      </ReactFlow>
    </div>
  );
}

/**
 * The canvas's dot grid, a 1px dot every 12px, moving with every pan and
 * zoom; dots near the pointer brighten a little (React Bits' Dot Grid).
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
