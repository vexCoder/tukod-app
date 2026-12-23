import {
  type EnvLine,
  envLines,
  isLineName,
  withLine,
  withNewLine,
  withoutLine,
} from '@tukod/tool-env';
import {
  AddRow,
  Icon,
  IconButton,
  ListEditor,
  ListRow,
  TextField,
} from '@tukod/ui';
import {CircleX, Eye, EyeOff, Minus, Pencil, X} from 'lucide-react';
import {useState} from 'react';
import {type Env, type EnvFile, messageOf} from '@/lib/api';
import {useEnvFiles, useSaveEnv} from '../../api/envs';

/**
 * What is in an env, line by line, each value hidden until its eye is
 * clicked. Without an env it is Default, the project's own, only to read.
 */
export function EnvLines({projectId, env}: {projectId: string; env?: Env}) {
  const {data: files, error} = useEnvFiles(projectId, env?.id ?? null);
  const {data: own} = useEnvFiles(projectId, null);
  const save = useSaveEnv(projectId);
  const [refused, setRefused] = useState<string | null>(null);
  if (error) return <Trouble>{messageOf(error)}</Trouble>;
  if (files === undefined) return null;
  if (files.length === 0) {
    return (
      <p className="flex h-row items-center pl-40 text-small text-faint">
        The project has no .env that git ignores.
      </p>
    );
  }

  /** Saves the env with these files. Throws why it can't. */
  const saveAll = async (next: EnvFile[]) => {
    if (env) await save.mutateAsync({id: env.id, files: next});
  };
  /** The same from a button, which says why under the lines. */
  async function press(next: EnvFile[]): Promise<void> {
    setRefused(null);
    try {
      await saveAll(next);
    } catch (e) {
      setRefused(messageOf(e));
    }
  }

  const missing = (own ?? []).filter(
    ({path}) => !files.some(file => file.path === path),
  );
  return (
    <>
      {files.map(file => (
        <section key={file.path} aria-label={file.path}>
          {(files.length > 1 || file.path !== '.env') && (
            <div className="flex h-28 items-center gap-6 pr-20 pl-40">
              <h3 className="font-mono text-caption text-faint">{file.path}</h3>
              <span className="flex-1" />
              {env && files.length > 1 && (
                <IconButton
                  icon={Minus}
                  size={14}
                  label={`Leave ${file.path} out of ${env.name}`}
                  onClick={() => press(files.filter(other => other !== file))}
                />
              )}
            </div>
          )}
          <Lines
            text={file.text}
            onSave={
              env &&
              (text =>
                saveAll(
                  files.map(other =>
                    other === file ? {...file, text} : other,
                  ),
                ))
            }
          />
        </section>
      ))}
      {env &&
        missing.map(({path}) => (
          <AddRow
            key={path}
            label={`Add ${path}, as the project has one there too`}
            onAdd={() => press([...files, {path, text: ''}])}
          />
        ))}
      {refused && <Trouble>{refused}</Trouble>}
    </>
  );
}

function Trouble({children}: {children: string}) {
  return (
    <p
      role="alert"
      className="flex min-h-row items-center gap-6 pr-20 pl-40 text-small text-failed"
    >
      <Icon icon={CircleX} size={12} />
      {children}
    </p>
  );
}

interface LinesProps {
  text: string;
  /** Saves the file with this in it. Without it, the lines are only to read. */
  onSave?: ((text: string) => Promise<void>) | undefined;
}

/** A .env file's lines, and a row to add one. */
function Lines({text, onSave}: LinesProps) {
  /** The line being changed, by where it is, or a new one. */
  const [editing, setEditing] = useState<number | 'new' | null>(null);
  const [error, setError] = useState<string | null>(null);
  const lines = envLines(text);
  const editor = (line?: EnvLine) => (
    <LineEditor
      line={line}
      taken={lines.filter(other => other !== line).map(({name}) => name)}
      onSave={async next => {
        await onSave?.(
          typeof editing === 'number'
            ? withLine(text, editing, next)
            : withNewLine(text, next),
        );
      }}
      onDone={() => setEditing(null)}
    />
  );
  async function remove(at: number): Promise<void> {
    setError(null);
    try {
      await onSave?.(withoutLine(text, at));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      {lines.map((line, at) => {
        // Kept by name, not place: removing a line never shows the next one's value.
        const nth = lines.slice(0, at).filter(l => l.name === line.name).length;
        return editing === at ? (
          <div key={`${line.name} ${nth}`}>{editor(line)}</div>
        ) : (
          <LineRow
            key={`${line.name} ${nth}`}
            line={line}
            {...(onSave && {
              onEdit: () => setEditing(at),
              onRemove: () => remove(at),
            })}
          />
        );
      })}
      {error && <Trouble>{error}</Trouble>}
      {onSave === undefined
        ? lines.length === 0 && (
            <p className="flex h-row items-center pl-40 text-small text-faint">
              It is empty.
            </p>
          )
        : editing !== 'new' && (
            <AddRow label="Add a line" onAdd={() => setEditing('new')} />
          )}
      {editing === 'new' && editor()}
    </>
  );
}

interface LineRowProps {
  line: EnvLine;
  onEdit?: () => void;
  onRemove?: () => unknown;
}

/** A line: its name, then its value once its eye is clicked. */
function LineRow({line: {name, value}, onEdit, onRemove}: LineRowProps) {
  const [shown, setShown] = useState(false);
  return (
    <ListRow
      title={name}
      mono
      {...(onEdit && {onOpen: onEdit})}
      line={
        value === '' ? (
          <span className="text-small text-faint">empty</span>
        ) : shown ? (
          <span className="relative truncate font-mono text-small text-muted select-text">
            {value}
          </span>
        ) : (
          <span aria-label="Hidden" className="text-small text-faint">
            ••••••••
          </span>
        )
      }
      action={
        value !== '' && (
          <IconButton
            icon={shown ? EyeOff : Eye}
            size={14}
            label={`${shown ? 'Hide' : 'Show'} ${name}`}
            onClick={() => setShown(!shown)}
          />
        )
      }
      actions={
        onEdit && (
          <>
            <IconButton
              icon={Pencil}
              label={`Change ${name}`}
              onClick={onEdit}
            />
            <IconButton
              icon={X}
              size={14}
              label={`Remove ${name}`}
              onClick={onRemove}
            />
          </>
        )
      }
    />
  );
}

interface LineEditorProps {
  /** The line changed; none to add one. */
  line?: EnvLine | undefined;
  /** The other lines' names. */
  taken: readonly string[];
  onSave: (line: EnvLine) => Promise<void>;
  /** Saved or given up: it closes. */
  onDone: () => void;
}

/** A line opened in place: its name and its value. */
function LineEditor({line, taken, onSave, onDone}: LineEditorProps) {
  const [name, setName] = useState(line?.name ?? '');
  const [value, setValue] = useState(line?.value ?? '');
  const [error, setError] = useState<string | null>(null);

  async function confirm(): Promise<void> {
    const trimmed = name.trim();
    if (!isLineName(trimmed)) {
      setError('Use letters, digits and _, like DB_HOST.');
      return;
    }
    if (taken.includes(trimmed)) {
      setError(`There is already a ${trimmed}.`);
      return;
    }
    try {
      await onSave({name: trimmed, value});
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={Pencil}
      indent
      confirmLabel={line ? 'Save' : 'Add'}
      confirmDisabled={name.trim() === ''}
      onConfirm={confirm}
      onCancel={onDone}
    >
      <TextField
        label="Name"
        value={name}
        onValueChange={next => {
          setName(next);
          setError(null);
        }}
        placeholder="DB_HOST"
        error={error}
        mono
        autoFocus={!line}
      />
      <TextField
        label="Value"
        value={value}
        onValueChange={setValue}
        mono
        autoFocus={line !== undefined}
        multiline={line?.value.includes('\n') ?? false}
      />
    </ListEditor>
  );
}
