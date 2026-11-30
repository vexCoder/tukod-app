import {Button} from '@ui-sdk/react/button';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
} from '@ui-sdk/react/field';
import {Input} from '@ui-sdk/react/input';
import {Radio, RadioGroup} from '@ui-sdk/react/radio';
import {Textarea} from '@ui-sdk/react/textarea';
import {Toolbar, ToolbarButton, ToolbarSeparator} from '@ui-sdk/react/toolbar';
import {
  ArrowRight,
  Bot,
  CircleX,
  Copy,
  type LucideIcon,
  Maximize,
  Minus,
  Pencil,
  Plus,
  Trash2,
  User,
} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {cn} from '../../utils/cn';
import {IconButton} from '../actions/IconButton';
import {Icon} from '../base/Icon';
import {REFUSAL} from '../forms/EditPanel';
import {COLUMN_COLORS, type ColumnColor, ColumnMark} from '../marks/ColumnMark';

export interface ColumnCardProps {
  name: string;
  color: ColumnColor;
  /** Who works its items: an agent, or you. */
  worker: 'agent' | 'you';
  /** It is the one the inspector shows. */
  picked?: boolean;
  /** Inside it, like the canvas's handles. */
  children?: ReactNode;
  className?: string;
}

/** A column on the workflow canvas: its colour, name, and who works it; picked has the accent. */
export function ColumnCard({
  name,
  color,
  worker,
  picked,
  children,
  className,
}: ColumnCardProps) {
  return (
    <div
      data-picked={picked ? '' : undefined}
      aria-label={name}
      className={cn(
        'relative flex h-44 w-150 items-center gap-8 border border-transparent bg-raised px-12 transition-colors duration-120',
        'data-picked:border-accent',
        className,
      )}
    >
      <ColumnMark color={color} className="text-body font-semibold text-fg">
        {name}
      </ColumnMark>
      <span className="flex-1" />
      <Icon
        icon={worker === 'agent' ? Bot : User}
        label={worker === 'agent' ? 'An agent works it' : 'You work it'}
        className="text-faint"
      />
      {children}
    </div>
  );
}

interface SavedWorkflowActions {
  board?: false;
  /** Renames the workflow. Without one, Rename is there but off. */
  onRename?: () => unknown;
  /** Removes the workflow. Without one, Remove is there but off. */
  onRemove?: () => unknown;
}

interface BoardActions {
  /** It is a task's board, which goes with its task: it can be saved as a workflow, not renamed or removed. */
  board: true;
  /** Saves the board as a new workflow. */
  onSaveAs: () => unknown;
}

export type CanvasActionsProps = (SavedWorkflowActions | BoardActions) & {
  /** Adds a column to the canvas. */
  onAddColumn: () => unknown;
  /** Something is being dragged on the canvas: the bar fades out of the way. */
  faded?: boolean;
};

/**
 * The canvas's own actions, floating on it: add a column, then rename or
 * remove the workflow, or, on a task's board, save it as a workflow.
 */
export function CanvasActions(props: CanvasActionsProps) {
  const {onAddColumn, faded} = props;
  const item =
    'flex cursor-default items-center gap-6 px-10 py-6 text-small transition-colors duration-120 outline-none hover:bg-hover focus-visible:bg-hover data-disabled:opacity-40';
  return (
    <Toolbar
      aria-label="Workflow"
      data-faded={faded ? '' : undefined}
      className="flex items-center gap-2 border border-edge bg-raised p-4 shadow-dialog transition-opacity duration-180 data-faded:pointer-events-none data-faded:opacity-0"
    >
      <ToolbarButton onClick={onAddColumn} className={cn(item, 'text-fg-soft')}>
        <Icon icon={Plus} />
        Column
      </ToolbarButton>
      <ToolbarSeparator className="h-16 w-1 bg-chip" />
      {props.board ? (
        <ToolbarButton
          onClick={props.onSaveAs}
          className={cn(item, 'text-fg-soft')}
        >
          <Icon icon={Copy} />
          Save as workflow
        </ToolbarButton>
      ) : (
        <>
          <ToolbarButton
            onClick={props.onRename}
            disabled={!props.onRename}
            className={cn(item, 'text-fg-soft')}
          >
            <Icon icon={Pencil} />
            Rename
          </ToolbarButton>
          <ToolbarButton
            onClick={props.onRemove}
            disabled={!props.onRemove}
            className={cn(item, 'text-muted')}
          >
            <Icon icon={Trash2} />
            Remove
          </ToolbarButton>
        </>
      )}
    </Toolbar>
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
    <div
      role="toolbar"
      aria-label="Zoom"
      className="flex items-center gap-2 border border-edge bg-raised p-4 shadow-dialog"
    >
      <IconButton
        icon={Minus}
        size={14}
        label="Zoom out"
        onClick={onZoomOut}
        className={ZOOM_BUTTON}
      />
      <span className="w-32 text-center font-mono text-small text-muted">
        {Math.round(zoom * 100)}%
      </span>
      <IconButton
        icon={Plus}
        size={14}
        label="Zoom in"
        onClick={onZoomIn}
        className={ZOOM_BUTTON}
      />
      <span aria-hidden className="h-16 w-1 bg-chip" />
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

export interface InspectorProps {
  /** What it shows, like a column's name. */
  title: string;
  /** Before the title, like a column's colour mark. */
  mark?: ReactNode;
  /**
   * Renames what it shows, from its title typed in place: on Enter, or once
   * you leave it, when the name changed. Without one, the title is fixed.
   */
  onRename?: (name: string) => unknown;
  /** Why the name was refused, in red under the title. */
  renameError?: string | null;
  /** Puts the cursor in the title, as for a column just added. */
  autoFocusTitle?: boolean;
  /** Removes what it shows. */
  onRemove?: () => unknown;
  /** Under the title, like a transition's route. */
  subtitle?: ReactNode;
  children: ReactNode;
}

interface TitleNameProps {
  title: string;
  onRename: (name: string) => unknown;
  error?: string | null;
  autoFocus?: boolean;
}

/**
 * The inspector's title, typed in place: a line under it shows while
 * hovered, and the accent draws over it while you type, as a field's does.
 */
function TitleName({title, onRename, error, autoFocus}: TitleNameProps) {
  const [draft, setDraft] = useState(title);
  const [last, setLast] = useState(title);
  // Once saved, or picked anew, it shows the name as it is now.
  if (title !== last) {
    setLast(title);
    setDraft(title);
  }
  const commit = () => {
    if (draft.trim() !== title) void onRename(draft);
  };
  return (
    <Field
      invalid={Boolean(error)}
      className="flex min-w-0 flex-1 flex-col gap-4"
    >
      <div className="relative">
        <Input
          aria-label="Name"
          value={draft}
          onValueChange={next => setDraft(next)}
          onKeyDown={event => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            commit();
          }}
          onBlur={commit}
          autoFocus={autoFocus}
          className={cn(
            'peer w-full truncate border-b bg-transparent pb-2 text-title font-semibold text-fg outline-none transition-colors duration-120',
            error
              ? 'border-failed motion-safe:animate-shake'
              : 'border-transparent hover:border-edge',
          )}
        />
        {/* The accent line, drawn from the left while you type. */}
        <span
          aria-hidden
          data-focus-line
          className={cn(
            'pointer-events-none absolute right-0 bottom-0 left-0 h-1 origin-left scale-x-0 bg-accent transition-[scale] duration-120',
            !error && 'peer-focus:scale-x-100',
          )}
        />
      </div>
      {error && (
        <FieldError match role="alert" className={REFUSAL}>
          <Icon icon={CircleX} size={12} />
          {error}
        </FieldError>
      )}
    </Field>
  );
}

/**
 * A picked column or transition, field by field, its title typed in place
 * to rename it; CanvasLayout places it beside the canvas.
 */
export function Inspector({
  title,
  mark,
  onRename,
  renameError,
  autoFocusTitle,
  onRemove,
  subtitle,
  children,
}: InspectorProps) {
  return (
    <aside aria-label={title} className="flex flex-col gap-20">
      <div className="flex flex-col gap-6">
        <div className="flex items-center gap-8">
          {mark}
          {onRename ? (
            <TitleName
              title={title}
              onRename={onRename}
              error={renameError}
              autoFocus={autoFocusTitle}
            />
          ) : (
            <h2 className="flex-1 truncate text-title font-semibold text-fg">
              {title}
            </h2>
          )}
          {onRemove && (
            <Button
              aria-label={`Remove ${title}`}
              onClick={onRemove}
              className="inline-flex cursor-default text-faint outline-none hover:text-failed focus-visible:text-fg"
            >
              <Icon icon={Trash2} />
            </Button>
          )}
        </div>
        {subtitle}
      </div>
      {children}
    </aside>
  );
}

export interface InspectorFieldProps {
  label: string;
  /** Faint under it, like what it does. */
  hint?: ReactNode;
  children: ReactNode;
}

/** One field in the inspector: its name faint above, a hint under. */
export function InspectorField({label, hint, children}: InspectorFieldProps) {
  return (
    <section aria-label={label} className="flex flex-col gap-8">
      <h3 className="text-caption text-faint">{label}</h3>
      {children}
      {hint && <div className="text-small text-faint">{hint}</div>}
    </section>
  );
}

export interface ColorSwatchesProps {
  value: ColumnColor;
  onValueChange: (color: ColumnColor) => void;
}

/** The palette's ten colours as swatches; the picked one is ringed, its name under. */
export function ColorSwatches({value, onValueChange}: ColorSwatchesProps) {
  return (
    <div className="flex flex-col gap-8">
      <RadioGroup
        aria-label="Colour"
        value={value}
        onValueChange={next => {
          const color = COLUMN_COLORS.find(c => c === next);
          if (color) onValueChange(color);
        }}
        className="flex gap-4"
      >
        {COLUMN_COLORS.map(color => (
          <Radio
            key={color}
            value={color}
            aria-label={color}
            className="flex size-24 cursor-default items-center justify-center border-[1.5px] border-transparent outline-none focus-visible:outline-1 focus-visible:outline-accent data-checked:border-fg"
          >
            <ColumnMark color={color} size={16} decorative />
          </Radio>
        ))}
      </RadioGroup>
      <span className="text-small text-faint">{value}</span>
    </div>
  );
}

export interface PromptFieldProps {
  label: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Saves it, once you leave the box. */
  onCommit?: (value: string) => unknown;
  hint?: string;
  placeholder?: string;
}

/** Longer text the agent is told, in a raised box, like a column's prompt. */
export function PromptField({
  label,
  value,
  onValueChange,
  onCommit,
  hint,
  placeholder,
}: PromptFieldProps) {
  return (
    <Field className="flex flex-col gap-8">
      <FieldLabel className="text-caption text-faint">{label}</FieldLabel>
      <Textarea
        value={value}
        onValueChange={next => onValueChange(next)}
        onBlur={() => void onCommit?.(value)}
        placeholder={placeholder}
        className="field-sizing-content min-h-40 resize-none bg-raised px-12 py-10 text-body text-fg outline-none placeholder:text-faint focus:outline-1 focus:outline-accent"
      />
      {hint && (
        <FieldDescription className="text-small text-faint">
          {hint}
        </FieldDescription>
      )}
    </Field>
  );
}

export interface WayOutProps {
  /** Who moves a work item along it: you, its agent finishing, or tukod at once. */
  icon: LucideIcon;
  name: string;
  /** Where it leads. */
  to: string;
  /** When it moves, like `when Claude Code finishes, after 1 check`. */
  hint?: string;
  onOpen?: () => unknown;
}

/** A transition out of a column, in its inspector: who takes it, where it leads, and when. */
export function WayOut({icon, name, to, hint, onOpen}: WayOutProps) {
  return (
    <div className="flex flex-col gap-1">
      <Button
        onClick={onOpen}
        className="flex cursor-default items-center gap-8 self-start text-body text-fg-soft outline-none hover:text-fg focus-visible:text-fg"
      >
        <Icon icon={icon} className="text-muted" />
        {name}
        <Icon icon={ArrowRight} size={12} className="text-faint" />
        {to}
      </Button>
      {hint && <p className="pl-20 text-small text-faint">{hint}</p>}
    </div>
  );
}
