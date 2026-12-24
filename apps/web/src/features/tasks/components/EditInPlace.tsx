// Words on a task's pages that are edited where they are: its title, its
// overview, or what one of its places changes.
import {EditPanel, IconButton, TextField, TitleInput} from '@tukod/ui';
import {Pencil} from 'lucide-react';
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {messageOf} from '@/lib/api';
import {useReadOnly} from '../hooks/read-only';
import {AddAction, InPlace} from './task/parts';

interface Opened {
  /** What is being edited, by its label. */
  label: string | null;
  /** How many times another was asked for meanwhile. */
  asked: number;
}

interface Editing extends Opened {
  /** Opens it, unless another is open: that one then says to finish it first. */
  start: (label: string) => void;
  stop: (label: string) => void;
}

const NOTHING: Opened = {label: null, asked: 0};

const EditingContext = createContext<Editing | null>(null);

/**
 * Around a page's words that are edited in place: one of them is, at a time.
 * `of` is whose page it is, like its task's id: once it shows another's,
 * nothing is being edited.
 */
export function OneEditAtATime({
  of,
  children,
}: {
  of?: string;
  children: ReactNode;
}) {
  const [opened, setOpened] = useState(NOTHING);
  const [whose, setWhose] = useState(of);
  if (of !== whose) {
    setWhose(of);
    setOpened(NOTHING);
  }
  const start = useCallback((label: string) => {
    setOpened(now =>
      now.label === null ? {label, asked: 0} : {...now, asked: now.asked + 1},
    );
  }, []);
  const stop = useCallback((label: string) => {
    setOpened(now => (now.label === label ? NOTHING : now));
  }, []);
  const editing = useMemo<Editing>(
    () => ({...opened, start, stop}),
    [opened, start, stop],
  );
  return (
    <EditingContext.Provider value={editing}>
      {children}
    </EditingContext.Provider>
  );
}

export interface EditInPlaceProps {
  /** What it is, like `Title`: its page has one of each. */
  label: string;
  value: string;
  /** Saves it, trimmed. What it throws is said under the field. */
  onSave: (value: string) => Promise<unknown>;
  /** The page's title, a path or a name in code, or some lines that can tag tasks. */
  kind: 'title' | 'code' | 'lines';
  placeholder?: string;
  /** Said when it is saved blank, as it can't be. Without it, it can. */
  required?: string;
  /** What adds it while it is blank, like `Add notes`. */
  add?: string;
  /** How it reads. */
  children: ReactNode;
}

/**
 * Words that a double-click, or the pencil that shows while they are hovered,
 * turns into a field where they are. Enter saves it, Esc leaves it as it was.
 * Blank, there is only a way to add them.
 */
export function EditInPlace(props: EditInPlaceProps) {
  const {label, value, add, children} = props;
  const readOnly = useReadOnly();
  const editing = useContext(EditingContext);
  if (editing === null) {
    throw new Error('An EditInPlace needs a OneEditAtATime around it.');
  }
  const {start, stop} = editing;
  // Gone, with its tab, it no longer keeps the others from opening.
  useEffect(() => () => stop(label), [stop, label]);
  if (readOnly) return value === '' ? null : children;
  const open = editing.label === label;
  return (
    <InPlace state={open ? 'editing' : 'reading'} className="gap-0">
      {open ? (
        <Editor {...props} asked={editing.asked} onDone={() => stop(label)} />
      ) : value === '' ? (
        <AddAction onClick={() => start(label)}>
          {add ?? `Add ${label.toLowerCase()}`}
        </AddAction>
      ) : (
        <div
          className="group/words flex items-start gap-10"
          onDoubleClick={() => start(label)}
        >
          <div className="min-w-0 flex-1">{children}</div>
          <IconButton
            icon={Pencil}
            label={`Edit ${label.toLowerCase()}`}
            onClick={() => start(label)}
            className="h-20 shrink-0 opacity-0 transition-opacity group-focus-within/words:opacity-100 group-hover/words:opacity-100"
          />
        </div>
      )}
    </InPlace>
  );
}

function Editor({
  label,
  value,
  onSave,
  kind,
  placeholder,
  required,
  asked,
  onDone,
}: EditInPlaceProps & {asked: number; onDone: () => void}) {
  const [words, setWords] = useState(value);
  const [refusal, setRefusal] = useState<string | null>(null);
  const form = useRef<HTMLDivElement>(null);
  const [before, setBefore] = useState(asked);
  if (asked !== before) {
    setBefore(asked);
    setRefusal('Save or cancel this one first.');
  }
  useEffect(() => {
    if (asked === 0) return;
    form.current?.querySelector<HTMLElement>('input, textarea')?.focus();
  }, [asked]);

  async function save(): Promise<void> {
    const next = words.trim();
    if (next === '' && required !== undefined) return setRefusal(required);
    if (next === value) return onDone();
    try {
      await onSave(next);
      onDone();
    } catch (error) {
      setRefusal(messageOf(error));
    }
  }
  const field = {
    label,
    value: words,
    onValueChange: (next: string) => {
      setRefusal(null);
      setWords(next);
    },
    placeholder,
    autoFocus: true,
  };
  return (
    <div ref={form}>
      <EditPanel
        label={`Edit ${label.toLowerCase()}`}
        onConfirm={save}
        onCancel={onDone}
        error={refusal}
        className="gap-8 bg-transparent p-0"
      >
        {kind === 'title' ? (
          <TitleInput {...field} />
        ) : (
          <TextField
            {...field}
            hideLabel
            {...(kind === 'code'
              ? {mono: true}
              : {multiline: true, tags: true, enterSaves: true})}
          />
        )}
      </EditPanel>
    </div>
  );
}
