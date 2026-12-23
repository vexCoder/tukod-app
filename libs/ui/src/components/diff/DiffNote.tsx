import {Button} from '@ui-sdk/react/button';
import {type KeyboardEvent, useEffect, useRef, useState} from 'react';
import {cn} from '../../utils/cn';
import {TextAction} from '../actions/TextAction';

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

/** A note's box: the width of the diff, a faint line over and under it, its text where the code starts. */
const BOX =
  'flex flex-col gap-8 border-y border-edge bg-raised pt-10 pr-16 pb-12 pl-70';

export interface NoteEditorProps {
  /** What it is about, like `Lines 86 to 88`. */
  about: string;
  /** What it starts with: a saved note's text, when editing one. */
  initial?: string;
  /** Hears what is written so far. */
  onChange?: (text: string) => void;
  /** Saves what was written; a blank note isn't saved. */
  onSave: (text: string) => void;
  onCancel: () => void;
}

/**
 * Writing a review note, under the lines it is about: the text with an
 * accent caret. Esc cancels; Ctrl or ⌘ with Enter saves.
 */
export function NoteEditor({
  about,
  initial = '',
  onChange,
  onSave,
  onCancel,
}: NoteEditorProps) {
  const [text, setText] = useState(initial);
  const field = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    // Editing a note goes on from its end.
    const end = field.current?.value.length ?? 0;
    field.current?.setSelectionRange(end, end);
  }, []);
  const blank = text.trim() === '';
  const save = () => {
    if (!blank) onSave(text.trim());
  };
  const keys = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Escape') {
      event.preventDefault();
      onCancel();
    } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) {
      event.preventDefault();
      save();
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
        aria-label="Review note"
        // A note is written the moment it opens.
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
        <span className="text-small text-faint">
          A draft until you send your notes
        </span>
        <span className="flex-1" />
        <Quiet tone="muted" onClick={onCancel}>
          Cancel
        </Quiet>
        <TextAction disabled={blank} onClick={save}>
          Save note
        </TextAction>
      </div>
    </div>
  );
}

export interface SavedNoteProps {
  /** What it is about, like `Lines 86 to 88`. */
  about: string;
  text: string;
  /** Hears when it is pointed at, by the mouse or the keyboard, and when it no longer is. */
  onPoint?: (pointed: boolean) => void;
  /** Without them, it can only be read. */
  onEdit?: () => void;
  onRemove?: () => void;
}

/** A saved review note, a draft until it is sent: the lines it is about, then what it says. */
export function SavedNote({
  about,
  text,
  onPoint,
  onEdit,
  onRemove,
}: SavedNoteProps) {
  return (
    <article
      aria-label="Review note"
      onPointerEnter={() => onPoint?.(true)}
      onPointerLeave={() => onPoint?.(false)}
      onFocus={() => onPoint?.(true)}
      onBlur={() => onPoint?.(false)}
      className={BOX}
    >
      <div className="flex flex-wrap items-center gap-12">
        <span className="text-caption text-faint">{about} · draft</span>
        <span className="flex-1" />
        {onEdit && <Quiet onClick={onEdit}>Edit</Quiet>}
        {onRemove && <Quiet onClick={onRemove}>Delete</Quiet>}
      </div>
      <p className="text-body leading-[1.5] break-words whitespace-pre-wrap text-fg select-text">
        {text}
      </p>
    </article>
  );
}
