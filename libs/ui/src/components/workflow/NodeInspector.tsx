import {Button} from '@ui-sdk/react/button';
import {
  Collapsible,
  CollapsiblePanel,
  CollapsibleTrigger,
} from '@ui-sdk/react/collapsible';
import {Field, FieldLabel} from '@ui-sdk/react/field';
import {Radio, RadioGroup} from '@ui-sdk/react/radio';
import {Textarea} from '@ui-sdk/react/textarea';
import {ChevronDown, Eye, type LucideIcon, Trash2} from 'lucide-react';
import {type ReactNode, useRef} from 'react';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {COLUMN_COLORS, type ColumnColor} from '../marks/ColumnMark';
import {KIND_TEXT, type NodeKind} from './kinds';

export interface NodeInspectorProps {
  kind: NodeKind;
  icon: LucideIcon;
  /** The node's name, like `Send`. */
  title: string;
  /** What it does, faint under its head. */
  description: ReactNode;
  /** Removes it. Without one, as for Start and End, it stays. */
  onRemove?: () => unknown;
  /** Its settings, field by field. */
  children?: ReactNode;
}

/**
 * The picked node, beside the canvas (handover §6, The inspector): its icon
 * in its kind's colour, its name and a bin, what it does, then its settings.
 */
export function NodeInspector({
  kind,
  icon,
  title,
  description,
  onRemove,
  children,
}: NodeInspectorProps) {
  return (
    <aside aria-label={title} className="flex flex-col gap-20">
      <div className="flex flex-col gap-8">
        <div className="flex items-center gap-8">
          <Icon icon={icon} size={16} className={KIND_TEXT[kind]} />
          <h2 className="min-w-0 flex-1 truncate text-title font-semibold text-fg">
            {title}
          </h2>
          {onRemove && (
            <Button
              aria-label={`Remove ${title}`}
              onClick={onRemove}
              className="inline-flex cursor-default text-faint outline-none transition-colors duration-120 hover:text-failed focus-visible:text-fg"
            >
              <Icon icon={Trash2} />
            </Button>
          )}
        </div>
        <p className="text-small text-faint">{description}</p>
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

export interface MessageFieldProps {
  label?: string;
  value: string;
  onValueChange: (value: string) => void;
  /** Saves it: once you leave the box, or a blank is put in from outside it. */
  onCommit?: (value: string) => unknown;
  /**
   * The blocks it can have, like `project`: each a filled chip that puts
   * `{project}` in, the whole current text when the Send runs.
   */
  blocks?: readonly string[];
  /** The blanks it can have, like `item.title`: each a chip that puts `{item.title}` in. */
  blanks: readonly string[];
  /** Faint under the chips, like what a block is. */
  note?: ReactNode;
  placeholder?: string;
}

/**
 * A Send's message: the text in a raised box, then its blocks and its blanks
 * as two rows of chips, each led by its name and each chip putting itself
 * in where the cursor was; then a note.
 */
export function MessageField({
  label = 'Message',
  value,
  onValueChange,
  onCommit,
  blocks = [],
  blanks,
  note,
  placeholder,
}: MessageFieldProps) {
  const box = useRef<HTMLTextAreaElement>(null);
  const caret = useRef<{start: number; end: number} | null>(null);
  const keep = () => {
    const at = box.current;
    if (at) caret.current = {start: at.selectionStart, end: at.selectionEnd};
  };
  const put = (blank: string) => {
    const text = `{${blank}}`;
    const at = box.current;
    const focused = at !== null && document.activeElement === at;
    // Where the cursor is, or was when the box was left; the end otherwise.
    const {start, end} = focused
      ? {start: at.selectionStart, end: at.selectionEnd}
      : (caret.current ?? {start: value.length, end: value.length});
    const next = value.slice(0, start) + text + value.slice(end);
    const after = start + text.length;
    caret.current = {start: after, end: after};
    onValueChange(next);
    if (focused) {
      requestAnimationFrame(() => at.setSelectionRange(after, after));
    } else {
      void onCommit?.(next);
    }
  };
  return (
    <Field className="flex flex-col gap-8">
      <FieldLabel className="text-caption text-faint">{label}</FieldLabel>
      <Textarea
        ref={box}
        value={value}
        onValueChange={next => onValueChange(next)}
        onBlur={() => {
          keep();
          void onCommit?.(value);
        }}
        placeholder={placeholder}
        className="field-sizing-content min-h-60 resize-none border border-edge bg-raised px-12 py-10 text-body text-fg outline-none transition-colors duration-120 placeholder:text-faint focus:border-accent-ink"
      />
      {(blocks.length > 0 || blanks.length > 0) && (
        <div className="flex flex-col gap-6">
          <ChipRow
            name="Blocks"
            chips={blocks}
            onPut={put}
            className="bg-chip text-fg-soft hover:text-fg"
          />
          <ChipRow
            name="Blanks"
            chips={blanks}
            onPut={put}
            className="border border-edge text-muted hover:border-strong hover:text-fg-soft"
          />
        </div>
      )}
      {note && <div className="text-small text-faint">{note}</div>}
    </Field>
  );
}

interface ChipRowProps {
  name: string;
  chips: readonly string[];
  onPut: (chip: string) => void;
  /** How its chips look: filled for blocks, outlined for blanks. */
  className: string;
}

/** A row of chips led by its name, 40 wide; each chip puts itself in. */
function ChipRow({name, chips, onPut, className}: ChipRowProps) {
  if (chips.length === 0) return null;
  return (
    <div className="flex items-start gap-6">
      <span className="w-40 shrink-0 pt-1 text-caption text-faint">{name}</span>
      <div role="group" aria-label={name} className="flex flex-wrap gap-6">
        {chips.map(chip => (
          <Button
            key={chip}
            aria-label={`Put in {${chip}}`}
            // The cursor stays in the box, where the chip goes.
            onPointerDown={event => event.preventDefault()}
            onClick={() => onPut(chip)}
            className={cn(
              'cursor-default px-6 py-1 font-mono text-caption outline-none transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-accent-ink',
              className,
            )}
          >
            {`{${chip}}`}
          </Button>
        ))}
      </div>
    </div>
  );
}

/** One labelled part of what an agent gets, like `This message`. */
export interface PromptPart {
  label: string;
  text: string;
  /**
   * The agent gets nothing here: `text` says why, faint and in words, not
   * as the agent's own text.
   */
  empty?: boolean;
}

export interface PromptPreviewProps {
  /** Its head, like `Preview · as W2 gets it`. */
  title: string;
  parts: readonly PromptPart[];
  defaultOpen?: boolean;
}

/**
 * What an agent gets, part by part, in a sunken box under an eye: the
 * exact text, its blanks filled in.
 */
export function PromptPreview({
  title,
  parts,
  defaultOpen = true,
}: PromptPreviewProps) {
  return (
    <Collapsible defaultOpen={defaultOpen} className="flex flex-col gap-8">
      <CollapsibleTrigger className="group flex cursor-default items-center gap-6 self-start text-caption text-faint outline-none hover:text-muted focus-visible:text-fg-soft">
        <Icon icon={Eye} size={12} />
        {title}
        <Icon
          icon={ChevronDown}
          size={12}
          className="-rotate-90 transition-transform duration-120 group-data-open:rotate-0"
        />
      </CollapsibleTrigger>
      <CollapsiblePanel className="h-(--collapsible-panel-height) overflow-hidden transition-[height] duration-180 ease-out data-ending-style:h-0 data-ending-style:duration-120 data-ending-style:ease-in data-starting-style:h-0">
        <div
          role="group"
          aria-label={title}
          className="flex flex-col gap-8 border border-line bg-sunken px-12 py-10"
        >
          {parts.map(part => (
            <section
              key={part.label}
              aria-label={part.label}
              className="flex flex-col gap-2"
            >
              <h4 className="text-caption text-faint">{part.label}</h4>
              <p
                className={
                  part.empty
                    ? 'text-small text-faint'
                    : 'font-mono text-small break-words whitespace-pre-wrap text-muted'
                }
              >
                {part.text}
              </p>
            </section>
          ))}
        </div>
      </CollapsiblePanel>
    </Collapsible>
  );
}

// Whole class names, so Tailwind finds them.
const HUE: Record<ColumnColor, string> = {
  gray: 'bg-hue-gray',
  red: 'bg-hue-red',
  orange: 'bg-hue-orange',
  amber: 'bg-hue-amber',
  green: 'bg-hue-green',
  teal: 'bg-hue-teal',
  blue: 'bg-hue-blue',
  indigo: 'bg-hue-indigo',
  purple: 'bg-hue-purple',
  pink: 'bg-hue-pink',
};

export interface ColorSwatchesProps {
  value: ColumnColor;
  onValueChange: (color: ColumnColor) => void;
  className?: string;
}

/** The ten hues as 14 squares in 22 cells; the picked one is ringed. */
export function ColorSwatches({
  value,
  onValueChange,
  className,
}: ColorSwatchesProps) {
  return (
    <RadioGroup
      aria-label="Colour"
      value={value}
      onValueChange={next => {
        const color = COLUMN_COLORS.find(c => c === next);
        if (color) onValueChange(color);
      }}
      className={cn('flex flex-wrap gap-4', className)}
    >
      {COLUMN_COLORS.map(color => (
        <Radio
          key={color}
          value={color}
          aria-label={color}
          className="flex size-22 cursor-default items-center justify-center outline-none transition-shadow duration-120 focus-visible:outline-1 focus-visible:outline-accent-ink data-checked:shadow-[inset_0_0_0_1.5px_var(--color-fg)]"
        >
          <span aria-hidden className={cn('size-14', HUE[color])} />
        </Radio>
      ))}
    </RadioGroup>
  );
}
