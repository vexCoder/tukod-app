import {Button} from '@ui-sdk/react/button';
import {Textarea} from '@ui-sdk/react/textarea';
import {
  ArrowUp,
  FileText,
  ImagePlus,
  ListPlus,
  type LucideIcon,
  Square,
  X,
} from 'lucide-react';
import {
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import MentionDeck, {type Mention, mentionId} from '../../bits/MentionDeck';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import {Avatar} from '../marks/Avatar';
import type {ChatStatus} from '../marks/Status';
import {matching, mentionAt, withMention} from './mention';

export interface ComposerFile {
  id: string;
  name: string;
  /** Its size, like `1.2 MB`. */
  size: string;
  /** Its kind, like `png` or `log`. */
  kind: string;
  /** A picture of it, for an image. */
  preview?: string;
}

export interface ComposerProps {
  /** What the agent is doing, which decides what the one button does. */
  status: ChatStatus;
  value: string;
  onValueChange: (value: string) => void;
  /**
   * Sends what is typed. While a turn runs it is queued, unless `now`: then
   * the turn stops and this goes instead. Once it settles, the box empties.
   */
  onSend: (text: string, options: {now: boolean}) => unknown;
  /**
   * What is sent while a turn runs always stops it and goes next, as a work
   * item's comments do: Enter sends now, and nothing is queued.
   */
  interrupts?: boolean;
  /** Stops the turn. Left out, the turn is stopped elsewhere: the button only sends. */
  onStop?: () => unknown;
  placeholder?: string;
  /** Where you are, said with what you send: a WhereTag. */
  where?: ReactNode;
  /** Files pasted in, to go with it. */
  files?: readonly ComposerFile[];
  onRemoveFile?: (id: string) => void;
  /**
   * Pictures pasted in, dropped on it, or picked with its picture button.
   * Left out, it takes none and has no picture button.
   */
  onAddFiles?: (files: File[]) => void;
  /** Who can be named with an `@`: typing one lists them. */
  mentions?: readonly Mention[];
  /** In a box with your avatar, as under a work item's comments. */
  boxed?: boolean;
  /** The hint while the agent works: until something is typed, or always when it interrupts. */
  workingHint?: string;
  className?: string;
}

const WORD: Record<ChatStatus, string> = {
  idle: 'idle',
  working: 'working',
  waiting: 'waiting on you',
};

/** The pictures among `files`. */
function picturesIn(files: FileList | null | undefined): File[] {
  return [...(files ?? [])].filter(file => file.type.startsWith('image/'));
}

/** What the one button does now. */
type Action = 'send' | 'now' | 'queue' | 'stop';

function actionOf(
  status: ChatStatus,
  typed: boolean,
  interrupts: boolean,
  stops: boolean,
): Action {
  if (status === 'idle') return 'send';
  if (!typed) return stops ? 'stop' : 'send';
  return interrupts ? 'now' : 'queue';
}

const BUTTON: Record<Action, {icon: LucideIcon; label: string; size: 12 | 16}> =
  {
    send: {icon: ArrowUp, label: 'Send', size: 16},
    now: {icon: ArrowUp, label: 'Send now', size: 16},
    queue: {icon: ListPlus, label: 'Queue', size: 16},
    stop: {icon: Square, label: 'Stop', size: 12},
  };

/** What the hint says while the agent works, by whether what is sent interrupts it. */
const WHILE_WORKING = {
  typed: {
    queues: 'sends after this turn · Ctrl+Enter sends now',
    interrupts: 'Enter stops the turn and sends it now',
  },
  empty: {
    queues: 'type to queue',
    interrupts: 'a message stops the turn and goes next',
  },
} as const;

/**
 * Where you write to the agent. Its one button sends, queues while a turn
 * runs, or stops the turn when nothing is typed. When it interrupts, what is
 * sent while a turn runs stops it and goes next instead of queueing.
 */
export function Composer({
  status,
  value,
  onValueChange,
  onSend,
  interrupts = false,
  onStop,
  placeholder = 'Message the agent…',
  where,
  files = [],
  onRemoveFile,
  onAddFiles,
  mentions = [],
  boxed,
  workingHint,
  className,
}: ComposerProps) {
  const [sending, setSending] = useState(false);
  const [dragging, setDragging] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const deck = useId();
  /** Where the caret is, while the box has the focus. */
  const [caret, setCaret] = useState<number | null>(null);
  /** The `@` whose list was closed, or whose name was picked. */
  const [settled, setSettled] = useState<number | null>(null);
  const [lit, setLit] = useState(0);
  /** Where the caret goes once the picked name is in the box. */
  const next = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (next.current === null) return;
    field.current?.setSelectionRange(next.current, next.current);
    next.current = null;
  }, [value]);

  const begun =
    mentions.length === 0 || caret === null ? null : mentionAt(value, caret);
  const named =
    begun === null || begun.from === settled
      ? []
      : matching(mentions, begun.term);
  const active = Math.min(lit, named.length - 1);
  // Pictures alone can be sent, with nothing typed.
  const typed = value.trim() !== '' || files.length > 0;
  const action = actionOf(status, typed, interrupts, onStop !== undefined);
  const mode = interrupts ? 'interrupts' : 'queues';
  const hint =
    status === 'idle'
      ? 'Enter to send · Shift+Enter for a new line'
      : interrupts && workingHint !== undefined
        ? workingHint
        : status === 'waiting' && !typed
          ? 'answer above, or stop the turn'
          : typed
            ? WHILE_WORKING.typed[mode]
            : (workingHint ?? WHILE_WORKING.empty[mode]);

  async function send(now: boolean): Promise<void> {
    if (!typed || sending) return;
    setSending(true);
    try {
      await onSend(value.trim(), {now});
      onValueChange('');
    } finally {
      setSending(false);
    }
  }

  function press(): Promise<void> | void {
    if (action === 'stop') return void onStop?.();
    return send(action === 'now');
  }

  /** Follows the caret as it moves; another `@`, or none, lists anew. */
  function follow(text: string, at: number | null): void {
    setCaret(at);
    const now = at === null ? null : mentionAt(text, at);
    if (now?.from !== begun?.from || now?.term !== begun?.term) setLit(0);
    if (now === null) setSettled(null);
  }

  function pick({name}: Mention): void {
    if (begun === null) return;
    const said = withMention(value, begun, name);
    next.current = said.caret;
    setSettled(begun.from);
    setCaret(said.caret);
    onValueChange(said.text);
  }

  /** The keys the list takes while it is open. Whether this was one. */
  function deckKey(event: KeyboardEvent<HTMLTextAreaElement>): boolean {
    if (named.length === 0 || event.nativeEvent.isComposing) return false;
    switch (event.key) {
      case 'ArrowDown':
        setLit((active + 1) % named.length);
        break;
      case 'ArrowUp':
        setLit((active - 1 + named.length) % named.length);
        break;
      case 'Enter':
      case 'Tab':
        if (event.shiftKey) return false;
        pick(named[active]!);
        break;
      case 'Escape':
        // Only the list closes, not what the box is in.
        event.stopPropagation();
        setSettled(begun!.from);
        break;
      default:
        return false;
    }
    event.preventDefault();
    return true;
  }

  function keydown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (deckKey(event)) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    // One that couldn't be sent stays in the box; whoever sends it says why.
    send(
      status !== 'idle' && (interrupts || event.ctrlKey || event.metaKey),
    ).catch(() => {});
  }

  function add(found: File[]): void {
    if (found.length > 0) onAddFiles?.(found);
  }

  /** Files dragged over it can be dropped, when it takes pictures. */
  function dragOver(event: DragEvent<HTMLDivElement>): void {
    if (!onAddFiles || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  }

  function drop(event: DragEvent<HTMLDivElement>): void {
    setDragging(false);
    if (!onAddFiles) return;
    event.preventDefault();
    add(picturesIn(event.dataTransfer.files));
  }

  const {icon, label, size} = BUTTON[action];
  const box = (
    <div
      onDragOver={dragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
      className={cn(
        'relative flex flex-col',
        boxed
          ? 'min-w-0 flex-1 border border-edge bg-raised'
          : 'border-t border-line bg-app',
        dragging && 'outline-1 -outline-offset-1 outline-accent-ink',
        !boxed && className,
      )}
    >
      {named.length > 0 && (
        <MentionDeck
          id={deck}
          mentions={named}
          active={active}
          onActive={setLit}
          onPick={pick}
          className="absolute bottom-[calc(100%+4px)] left-0"
        />
      )}
      <div
        // The caret moving in the box reaches here from it.
        onSelect={() => {
          const at = field.current;
          if (at && document.activeElement === at) {
            follow(at.value, at.selectionStart);
          }
        }}
        className="flex flex-col gap-12 pt-12 pr-12 pb-8 pl-14"
      >
        {where}
        {files.length > 0 && (
          <ul aria-label="Files" className="flex flex-wrap gap-6">
            {files.map(file => (
              <li
                key={file.id}
                className="flex items-center gap-8 bg-raised py-4 pr-8 pl-4"
              >
                {file.preview ? (
                  <img
                    src={file.preview}
                    alt=""
                    className="size-28 object-cover"
                  />
                ) : (
                  <span className="flex size-28 items-center justify-center bg-sheet text-muted">
                    <Icon icon={FileText} />
                  </span>
                )}
                <span className="flex flex-col gap-1">
                  <span className="text-small text-fg">{file.name}</span>
                  <span className="font-mono text-caption text-faint">
                    {file.size} · {file.kind}
                  </span>
                </span>
                {onRemoveFile && (
                  <Button
                    aria-label={`Remove ${file.name}`}
                    onClick={() => onRemoveFile(file.id)}
                    className="inline-flex cursor-default text-faint outline-none hover:text-muted focus-visible:text-fg"
                  >
                    <Icon icon={X} size={12} />
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
        <Textarea
          ref={field}
          aria-label="Message"
          aria-autocomplete={mentions.length > 0 ? 'list' : undefined}
          aria-controls={named.length > 0 ? deck : undefined}
          aria-activedescendant={
            named.length > 0 ? mentionId(deck, active) : undefined
          }
          rows={1}
          placeholder={placeholder}
          value={value}
          onValueChange={typed => {
            follow(typed, field.current?.selectionStart ?? null);
            onValueChange(typed);
          }}
          onBlur={() => setCaret(null)}
          onKeyDown={keydown}
          onPaste={event => {
            const found = picturesIn(event.clipboardData.files);
            if (!onAddFiles || found.length === 0) return;
            event.preventDefault();
            add(found);
          }}
          className="field-sizing-content max-h-200 min-h-20 resize-none bg-transparent text-body text-fg outline-none placeholder:text-faint"
        />
        <div className="flex h-control items-center gap-8">
          {onAddFiles && (
            <>
              <Button
                aria-label="Add pictures"
                title="Add pictures · or paste or drop them in"
                onClick={() => picker.current?.click()}
                className="-ml-4 flex size-control shrink-0 cursor-default items-center justify-center text-faint outline-none hover:text-muted focus-visible:text-fg"
              >
                <Icon icon={ImagePlus} size={16} />
              </Button>
              <input
                ref={picker}
                type="file"
                accept="image/*"
                multiple
                hidden
                aria-label="Pictures to add"
                onChange={event => {
                  add(picturesIn(event.currentTarget.files));
                  event.currentTarget.value = '';
                }}
              />
            </>
          )}
          <span
            className={cn(
              'text-caption',
              status === 'waiting' ? 'text-needs-you' : 'text-muted',
            )}
          >
            {WORD[status]}
          </span>
          <span className="flex-1 truncate text-caption text-faint">
            {hint}
          </span>
          <Button
            aria-label={label}
            aria-keyshortcuts={action === 'stop' ? undefined : 'Enter'}
            disabled={action === 'send' && (!typed || sending)}
            onClick={press}
            className={cn(
              'flex size-control shrink-0 cursor-default items-center justify-center outline-none focus-visible:outline-1 focus-visible:outline-accent-ink',
              action === 'stop'
                ? 'bg-control text-fg-soft hover:bg-chip'
                : 'bg-accent text-on-accent data-disabled:bg-control data-disabled:text-faint',
            )}
          >
            <Icon
              key={action}
              icon={icon}
              size={size}
              className={cn(
                action === 'stop' && 'fill-current',
                'transition-[opacity,scale] duration-120 starting:opacity-0 motion-safe:starting:scale-50',
              )}
            />
          </Button>
        </div>
      </div>
    </div>
  );
  if (!boxed) return box;
  return (
    <div className={cn('flex gap-10 pt-10', className)}>
      <Avatar kind="you" label="You" />
      {box}
    </div>
  );
}
