import {Button} from '@ui-sdk/react/button';
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {
  CircleCheck,
  CircleX,
  CopyPlus,
  type LucideIcon,
  Maximize,
  Minus,
  Pencil,
  Plus,
  Trash2,
} from 'lucide-react';
import {cn} from '../../utils/cn';
import {IconButton} from '../actions/IconButton';
import {Icon} from '../base/Icon';
import {KIND_FILL, KIND_TEXT, type NodeKind} from './kinds';

/** A kind of node to add: its type, name and icon. */
export interface PaletteNode {
  type: string;
  label: string;
  icon: LucideIcon;
}

/** The nodes of one kind, as the palette and the + Node menu group them. */
export interface PaletteGroup {
  kind: NodeKind;
  /** Like `Events`. */
  name: string;
  /** What the kind does, faint beside its name. */
  note: string;
  nodes: readonly PaletteNode[];
}

/** A floating bar on the canvas: raised, outlined, with its own shadow. */
const BAR =
  'flex items-center gap-2 border border-edge bg-raised p-4 shadow-menu';
/** One tool on it: its icon muted, its words soft. */
const TOOL =
  'flex cursor-default items-center gap-6 px-10 py-6 text-small text-fg-soft outline-none transition-colors duration-120 hover:bg-hover focus-visible:bg-hover data-open:bg-hover data-disabled:opacity-40';
const SEPARATOR = 'h-16 w-1 bg-edge';

/** It scales out from its button (base) and closes a step quicker (fast). */
const MENU =
  'max-h-[70vh] w-208 overflow-y-auto border border-edge bg-raised p-4 outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in';

export interface CanvasActionsProps {
  onRename: () => unknown;
  /** Makes a saved copy of it. */
  onDuplicate: () => unknown;
  onRemove: () => unknown;
  /** It's the only saved workflow, so it can't be removed. */
  lastOne?: boolean;
  /** What + Node offers, kind by kind. */
  groups: readonly PaletteGroup[];
  /** Adds a node of this type, where the canvas puts a new one. */
  onAddNode: (type: string) => unknown;
  /** Something is being dragged on the canvas: the bar fades out of the way. */
  faded?: boolean;
}

/**
 * The canvas's own actions, floating at its top left: + Node, then rename,
 * duplicate or remove the workflow.
 */
export function CanvasActions({
  groups,
  onAddNode,
  onRename,
  onDuplicate,
  onRemove,
  lastOne,
  faded,
}: CanvasActionsProps) {
  return (
    <div
      role="toolbar"
      aria-label="Workflow"
      data-faded={faded ? '' : undefined}
      className={cn(
        BAR,
        'transition-opacity duration-180 data-faded:pointer-events-none data-faded:opacity-0',
      )}
    >
      <Menu>
        <MenuTrigger className={TOOL}>
          <Icon icon={Plus} className="text-muted" />
          Node
        </MenuTrigger>
        <MenuContent align="start" sideOffset={4} className={MENU}>
          {groups.map(group => (
            <MenuGroup key={group.kind} className="flex flex-col">
              <MenuGroupLabel className="flex items-center gap-8 px-10 pt-6 pb-2 text-small font-semibold text-muted">
                <span
                  aria-hidden
                  className={cn('size-8', KIND_FILL[group.kind])}
                />
                {group.name}
              </MenuGroupLabel>
              {group.nodes.map(node => (
                <MenuItem
                  key={node.type}
                  value={node.type}
                  onSelect={() => void onAddNode(node.type)}
                  className="flex h-28 cursor-default items-center gap-8 px-10 text-body text-fg-soft outline-none transition-colors duration-120 data-highlighted:bg-hover"
                >
                  <Icon
                    icon={node.icon}
                    size={12}
                    className={KIND_TEXT[group.kind]}
                  />
                  {node.label}
                </MenuItem>
              ))}
            </MenuGroup>
          ))}
        </MenuContent>
      </Menu>
      <span aria-hidden className={SEPARATOR} />
      <Button onClick={onRename} className={TOOL}>
        <Icon icon={Pencil} className="text-muted" />
        Rename
      </Button>
      <Button onClick={onDuplicate} className={TOOL}>
        <Icon icon={CopyPlus} className="text-muted" />
        Duplicate
      </Button>
      <Button
        onClick={onRemove}
        disabled={lastOne}
        title={lastOne ? "The last workflow can't be removed" : undefined}
        className={TOOL}
      >
        <Icon icon={Trash2} className="text-muted" />
        Remove
      </Button>
    </div>
  );
}

export interface ValidityChipProps {
  /** How many problems stop it working: none is Valid. */
  problems: number;
  /** The problems are shown beside the canvas. */
  open?: boolean;
  /** Shows or hides them. */
  onToggle: () => unknown;
}

/** Whether the workflow works, floating at the canvas's top right: Valid, or how many problems it has. */
export function ValidityChip({problems, open, onToggle}: ValidityChipProps) {
  const valid = problems === 0;
  return (
    <div className={BAR}>
      <Button aria-pressed={open ?? false} onClick={onToggle} className={TOOL}>
        <Icon
          icon={valid ? CircleCheck : CircleX}
          className={valid ? 'text-done' : 'text-failed'}
        />
        {valid
          ? 'Valid'
          : `${problems} ${problems === 1 ? 'problem' : 'problems'}`}
      </Button>
    </div>
  );
}

export interface ZoomBarProps {
  /** How far in the canvas is: 1 is life size. */
  zoom: number;
  onZoomOut: () => unknown;
  onZoomIn: () => unknown;
  /** Fits the whole workflow in view. */
  onFit: () => unknown;
}

const ZOOM_BUTTON = 'h-26 w-34 hover:bg-hover';

/** The canvas's zoom, floating at its corner: out, how far in whole percent, in, and fit. */
export function ZoomBar({zoom, onZoomOut, onZoomIn, onFit}: ZoomBarProps) {
  return (
    <div role="toolbar" aria-label="Zoom" className={BAR}>
      <IconButton
        icon={Minus}
        size={14}
        label="Zoom out"
        onClick={onZoomOut}
        className={ZOOM_BUTTON}
      />
      <span className="w-40 text-center font-mono text-small text-muted">
        {Math.round(zoom * 100)}%
      </span>
      <IconButton
        icon={Plus}
        size={14}
        label="Zoom in"
        onClick={onZoomIn}
        className={ZOOM_BUTTON}
      />
      <span aria-hidden className={SEPARATOR} />
      <IconButton
        icon={Maximize}
        size={14}
        label="Fit"
        onClick={onFit}
        className={ZOOM_BUTTON}
      />
    </div>
  );
}
