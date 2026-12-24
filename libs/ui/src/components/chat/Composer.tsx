import {Button} from '@ui-sdk/react/button';
import {Textarea} from '@ui-sdk/react/textarea';
import {
  ArrowUp,
  ListPlus,
  type LucideIcon,
  Paperclip,
  Square,
  X,
} from 'lucide-react';
import {
  type DragEvent,
  type KeyboardEvent,
  type ReactNode,
  useRef,
  useState,
} from 'react';
import type {Mention} from '../../bits/MentionDeck';
import {cn} from '../../utils/cn';
import {Icon} from '../base/Icon';
import type {ChatStatus} from '../marks/Status';
import {useTaskMentions} from '../marks/TaskTags';
import {FILE_TILE, FileFace, type ShownFile} from './Files';
import {useNaming} from './use-naming';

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
  /** Files to go with it. */
  files?: readonly ShownFile[];
  onRemoveFile?: (id: string) => void;
  /**
   * Files of any kind pasted in, dropped on it, or picked with its paperclip.
   * Left out, it takes none and has no paperclip.
   */
  onAddFiles?: (files: File[]) => void;
  /**
   * Who can be named with an `@`: typing one lists them, as a `#` lists the
   * tasks around it that can be tagged.
   */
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
  const tasks = useTaskMentions();
  const naming = useNaming({
    field,
    value,
    onValueChange,
    lists: [
      {sign: '@', label: 'Agents to ask', of: mentions},
      {sign: '#', label: 'Tasks to tag', of: tasks},
    ],
    deckClassName: 'absolute bottom-[calc(100%+4px)] left-0',
  });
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

  function keydown(event: KeyboardEvent<HTMLTextAreaElement>): void {
    if (naming.onKeyDown(event)) return;
    if (event.key !== 'Enter' || event.shiftKey) return;
    event.preventDefault();
    // One that couldn't be sent stays in the box; whoever sends it says why.
    send(
      status !== 'idle' && (interrupts || event.ctrlKey || event.metaKey),
    ).catch(() => {});
  }

  function add(files: FileList | null): void {
    if (files && files.length > 0) onAddFiles?.([...files]);
  }

  /** Files dragged over it can be dropped, when it takes them. */
  function dragOver(event: DragEvent<HTMLDivElement>): void {
    if (!onAddFiles || !event.dataTransfer.types.includes('Files')) return;
    event.preventDefault();
    setDragging(true);
  }

  function drop(event: DragEvent<HTMLDivElement>): void {
    setDragging(false);
    if (!onAddFiles) return;
    event.preventDefault();
    add(event.dataTransfer.files);
  }

  const {icon, label, size} = BUTTON[action];
  return (
    <div
      onDragOver={dragOver}
      onDragLeave={() => setDragging(false)}
      onDrop={drop}
      className={cn(
        'relative flex flex-col',
        boxed ? 'border border-edge bg-raised' : 'border-t border-line bg-app',
        dragging && 'outline-1 -outline-offset-1 outline-accent-ink',
        className,
      )}
    >
      {naming.deck}
      <div
        // The caret moving in the box reaches here from it.
        onSelect={naming.onSelect}
        className="flex flex-col gap-12 pt-12 pr-12 pb-8 pl-14"
      >
        {where}
        {files.length > 0 && (
          <ul aria-label="Files" className="flex flex-wrap gap-6">
            {files.map(file => (
              <li key={file.id} className={FILE_TILE}>
                <FileFace file={file} />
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
          {...naming.aria}
          rows={1}
          placeholder={placeholder}
          value={value}
          onValueChange={naming.onType}
          onBlur={naming.onBlur}
          onKeyDown={keydown}
          onPaste={event => {
            const {files: pasted} = event.clipboardData;
            if (!onAddFiles || pasted.length === 0) return;
            event.preventDefault();
            add(pasted);
          }}
          className="field-sizing-content max-h-200 min-h-20 resize-none bg-transparent text-body text-fg outline-none placeholder:text-faint"
        />
        <div className="flex h-control items-center gap-8">
          {onAddFiles && (
            <>
              <Button
                aria-label="Add files"
                title="Add files · or paste or drop them in"
                onClick={() => picker.current?.click()}
                className="-ml-4 flex size-control shrink-0 cursor-default items-center justify-center text-faint outline-none hover:text-muted focus-visible:text-fg"
              >
                <Icon icon={Paperclip} size={16} />
              </Button>
              <input
                ref={picker}
                type="file"
                multiple
                hidden
                aria-label="Files to add"
                onChange={event => {
                  add(event.currentTarget.files);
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
}
