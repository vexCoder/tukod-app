import {Button} from '@ui-sdk/react/button';
import {CircleCheck} from 'lucide-react';
import {type KeyboardEvent, useEffect, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';
import {Icon} from '../base/Icon';
import type {NoteState} from './types';

/** A quiet word to press, like Cancel or Edit: it brightens one step while hovered. */
function Quiet({
  children,
  onClick,
  tone = 'faint',
}: {
  children: string;
  onClick: () => unknown;
  tone?: 'faint' | 'muted';
}) {
  return (
    <Button
      onClick={onClick}
      className={cn(
        'cursor-default text-small outline-none transition-colors duration-120 focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent-ink',
        tone === 'faint'
          ? 'text-faint hover:text-fg-soft'
          : 'text-muted hover:text-fg',
      )}
    >
      {children}
    </Button>
  );
}

/** A comment's box: the width of the diff, a faint line over and under it, its text where the code starts. */
const BOX =
  'flex flex-col gap-8 border-y border-edge bg-raised pt-10 pr-16 pb-12 pl-70';

export interface NoteEditorProps {
  /** What it is about, like `Lines 86 to 88`. */
  about: string;
  /** What it starts with: a saved comment's text, when editing one. */
  initial?: string;
  /** Hears what is written so far. */
  onChange?: (text: string) => void;
  /** Saves what was written, unless it is blank, and gives why it couldn't be. */
  onSave: (text: string) => void | Promise<string | null>;
  onCancel: () => void;
}

/**
 * Writing a comment, under the lines it is about: the text with an accent
 * caret. Esc cancels; Ctrl or ⌘ with Enter saves. It stays, saying why,
 * when it can't be saved.
 */
export function NoteEditor({
  about,
  initial = '',
  onChange,
  onSave,
  onCancel,
}: NoteEditorProps) {
  const [text, setText] = useState(initial);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Editing one goes on from its end.
    const end = field.current?.value.length ?? 0;
    field.current?.setSelectionRange(end, end);
  }, []);
  const blank = text.trim() === '';
  const save = async () => {
    if (blank || saving) return;
    setSaving(true);
    setError((await onSave(text.trim())) ?? null);
    setSaving(false);
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      void save();
    }
  };
  return (
    <div
      className={cn(
        BOX,
        'transition duration-180 starting:opacity-0 motion-safe:starting:-translate-y-2',
      )}
    >
      <span className="text-caption text-faint">{about}</span>
      <textarea
        ref={field}
        aria-label="Comment"
        // It is written the moment it opens.
        autoFocus
        rows={2}
        value={text}
        onChange={event => {
          setText(event.target.value);
          onChange?.(event.target.value);
        }}
        onKeyDown={keys}
        className="field-sizing-content min-h-36 w-full resize-none bg-transparent text-body text-fg caret-accent-ink outline-none"
      />
      <div className="flex flex-wrap items-center gap-12">
        {error === null ? (
          <span className="text-small text-faint">
            Agents can read it once it’s saved
          </span>
        ) : (
          <span role="alert" className="text-small text-failed">
            {error}
          </span>
        )}
        <span className="flex-1" />
        <Quiet tone="muted" onClick={onCancel}>
          Cancel
        </Quiet>
        <TextAction disabled={blank || saving} onClick={save}>
          Save comment
        </TextAction>
      </div>
    </div>
  );
}

const STATES: Record<NoteState, string | null> = {
  open: null,
  asked: 'changes requested',
  done: 'done',
};

export interface SavedNoteProps {
  /** What names it, like `C1`. */
  name: string;
  /** What it is about, like `Lines 86 to 88`. */
  about: string;
  text: string;
  state?: NoteState;
  /** What the agent did about it, or its answer. */
  outcome?: string | null;
  /** Hears when it is pointed at, by the mouse or the keyboard, and when it no longer is. */
  onPoint?: (pointed: boolean) => void;
  /** Without them, it can only be read. */
  onEdit?: () => void;
  onRemove?: () => void;
}

/** A saved comment: its name, the lines it is about and where it is at, then what it says and what was done about it. */
export function SavedNote({
  name,
  about,
  text,
  state = 'open',
  outcome = null,
  onPoint,
  onEdit,
  onRemove,
}: SavedNoteProps) {
  const at = STATES[state];
  return (
    <article
      aria-label={`Comment ${name}`}
      data-part={name}
      onPointerEnter={() => onPoint?.(true)}
      onPointerLeave={() => onPoint?.(false)}
      onFocus={() => onPoint?.(true)}
      onBlur={() => onPoint?.(false)}
      className={BOX}
    >
      <div className="flex flex-wrap items-center gap-12">
        <span className="text-caption text-faint">
          <span className="font-mono text-muted">{name}</span> · {about}
          {at && ` · ${at}`}
        </span>
        <span className="flex-1" />
        {onEdit && <Quiet onClick={onEdit}>Edit</Quiet>}
        {onRemove && <Quiet onClick={onRemove}>Delete</Quiet>}
      </div>
      <p className="text-body leading-[1.5] break-words whitespace-pre-wrap text-fg select-text">
        {text}
      </p>
      {outcome !== null && (
        <p className="flex gap-8 text-body leading-[1.5] text-muted">
          <Icon icon={CircleCheck} className="mt-4 text-done" />
          <span className="min-w-0 break-words whitespace-pre-wrap select-text">
            {outcome}
          </span>
        </p>
      )}
    </article>
  );
}
