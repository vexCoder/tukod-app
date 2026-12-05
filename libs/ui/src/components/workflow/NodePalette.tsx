import {Input} from '@ui-sdk/react/input';
import {Search} from 'lucide-react';
import {type DragEvent, type KeyboardEvent, useState} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import type {PaletteGroup, PaletteNode} from './CanvasBars';
import {KIND_FILL, KIND_TEXT, type NodeKind} from './kinds';

/** What a node dragged from the palette carries: its type, under this name. */
export const NODE_DRAG_TYPE = 'application/x-tukod-node';

export interface NodePaletteProps {
  groups: readonly PaletteGroup[];
  /** Adds one where the canvas puts a new node, from a click or Enter. */
  onAdd?: (type: string) => unknown;
}

/** The nodes whose names have the words typed in them. */
function matching(
  groups: readonly PaletteGroup[],
  query: string,
): PaletteGroup[] {
  const wanted = query.trim().toLowerCase();
  if (wanted === '') return [...groups];
  return groups
    .map(g => ({
      ...g,
      nodes: g.nodes.filter(n => n.label.toLowerCase().includes(wanted)),
    }))
    .filter(g => g.nodes.length > 0);
}

/**
 * The sidebar's node palette (handover §6, The window): Nodes, a Find a
 * node… row, then each kind's nodes under its coloured head. A node is
 * dragged onto the canvas, or added with a click.
 */
export function NodePalette({groups, onAdd}: NodePaletteProps) {
  const [query, setQuery] = useState('');
  const shown = matching(groups, query);
  return (
    <section aria-label="Nodes" className="flex flex-col">
      <div className="flex items-baseline gap-8 px-20 pt-14 pb-4">
        <h2 className="flex-1 text-small font-semibold text-faint">Nodes</h2>
        <span className="text-caption text-faint">drag onto the canvas</span>
      </div>
      <label className="flex h-sidebar-item items-center gap-8 px-20">
        <Icon icon={Search} className="text-faint" />
        <Input
          aria-label="Find a node"
          value={query}
          onValueChange={next => setQuery(next)}
          placeholder="Find a node…"
          className="min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-faint"
        />
      </label>
      {shown.length === 0 && (
        <p className="px-20 py-4 text-small text-faint">
          No node is called that.
        </p>
      )}
      {shown.map(group => (
        <div
          key={group.kind}
          role="group"
          aria-label={group.name}
          className="flex flex-col"
        >
          <div className="flex items-center gap-8 px-20 pt-6 pb-2">
            <span
              aria-hidden
              className={cn('size-8 shrink-0', KIND_FILL[group.kind])}
            />
            <span className="text-small font-semibold text-muted">
              {group.name}
            </span>
            <span className="min-w-0 truncate text-caption text-faint">
              {group.note}
            </span>
          </div>
          {group.nodes.map(node => (
            <PaletteRow
              key={node.type}
              node={node}
              kind={group.kind}
              onAdd={onAdd}
            />
          ))}
        </div>
      ))}
    </section>
  );
}

function PaletteRow({
  node,
  kind,
  onAdd,
}: {
  node: PaletteNode;
  kind: NodeKind;
  onAdd?: (type: string) => unknown;
}) {
  const start = (event: DragEvent) => {
    event.dataTransfer.setData(NODE_DRAG_TYPE, node.type);
    event.dataTransfer.effectAllowed = 'copy';
  };
  const key = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    event.preventDefault();
    void onAdd?.(node.type);
  };
  return (
    <div
      role="button"
      tabIndex={0}
      draggable
      onDragStart={start}
      onClick={() => void onAdd?.(node.type)}
      onKeyDown={key}
      className="flex h-22 cursor-grab items-center gap-8 pr-20 pl-36 text-body text-fg-soft outline-none transition-colors duration-120 select-none hover:bg-hover focus-visible:outline-1 focus-visible:-outline-offset-1 focus-visible:outline-accent-ink active:cursor-grabbing"
    >
      <Icon icon={node.icon} size={12} className={KIND_TEXT[kind]} />
      <span className="truncate">{node.label}</span>
    </div>
  );
}
