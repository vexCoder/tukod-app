import {
  AddRow,
  ConfirmDialog,
  Icon,
  ListEditor,
  ListRow,
  type MenuAction,
  MoreMenu,
  TextAction,
  TextField,
} from '@tukod/ui';
import {
  CircleX,
  Copy,
  FileText,
  FolderOpen,
  Pencil,
  Replace,
  X,
} from 'lucide-react';
import {useState} from 'react';
import {type FileVersion, messageOf, type ProjectFile} from '@/lib/api';
import {useFileChanges, useVersionContent} from '../../api/files';
import {usePickFile} from '../../api/projects';
import {sizeOf} from '../../utils/files/size';

/** What is open in place of a row, or at the end of the list. */
type Open =
  | {kind: 'upload'}
  | {kind: 'copy'; of: {id: string | null; name: string}}
  | {kind: 'rename'; version: FileVersion}
  /** What is in a version; in Default for `null`. */
  | {kind: 'content'; id: string | null};

/**
 * A file's versions: Default, which is the project's own file as it is now,
 * then the ones added, and a row to upload another.
 */
export function FileVersions({file}: {file: ProjectFile}) {
  const {saveVersion, removeVersion} = useFileChanges(file.projectId);
  const pickFile = usePickFile();
  const [open, setOpen] = useState<Open | null>(null);
  const [asked, setAsked] = useState<FileVersion | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const close = () => setOpen(null);

  const copy = (of: {id: string | null; name: string}): MenuAction => ({
    label: 'Duplicate…',
    icon: Copy,
    onSelect: () => setOpen({kind: 'copy', of}),
  });
  const shows = (id: string | null) =>
    open?.kind === 'content' && open.id === id;
  const toggle = (id: string | null) =>
    setOpen(shows(id) ? null : {kind: 'content', id});

  async function replace(id: string): Promise<void> {
    setError(null);
    try {
      const upload = await pickFile.mutateAsync({});
      if (upload === null) return;
      await saveVersion.mutateAsync({id, content: {upload}});
      close();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <>
      <ListRow
        icon={<Icon icon={FileText} className="text-faint" />}
        title="Default"
        line={
          <span className="truncate text-small text-faint">
            {file.inProject
              ? 'the project’s own file, as it is now'
              : 'the project has no file there now, so a task gets none'}
          </span>
        }
        {...(file.inProject && {
          open: shows(null),
          onOpen: () => toggle(null),
          action: (
            <MoreMenu
              label="Default's actions"
              small
              actions={[copy({id: null, name: 'Default'})]}
            />
          ),
        })}
      />
      {shows(null) && <Content file={file} id={null} onDone={close} />}
      {file.versions.map(version => (
        <div key={version.id}>
          {open?.kind === 'rename' && open.version.id === version.id ? (
            <VersionEditor file={file} open={open} onDone={close} />
          ) : (
            <ListRow
              icon={<Icon icon={FileText} className="text-faint" />}
              title={version.name}
              open={shows(version.id)}
              onOpen={() => toggle(version.id)}
              line={
                <span className="text-small text-faint">
                  {sizeOf(version.size)}
                </span>
              }
              action={
                <MoreMenu
                  label={`${version.name}'s actions`}
                  small
                  actions={[
                    copy(version),
                    {
                      label: 'Replace…',
                      icon: Replace,
                      onSelect: () => void replace(version.id),
                    },
                    {
                      label: 'Rename…',
                      icon: Pencil,
                      onSelect: () => setOpen({kind: 'rename', version}),
                    },
                    {
                      label: 'Remove…',
                      icon: X,
                      danger: true,
                      onSelect: () => {
                        setError(null);
                        setAsked(version);
                        setAsking(true);
                      },
                    },
                  ]}
                />
              }
            />
          )}
          {shows(version.id) && (
            <Content file={file} id={version.id} onDone={close} />
          )}
        </div>
      ))}
      {error && (
        <p
          role="alert"
          className="flex min-h-row items-center gap-6 pr-20 pl-40 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
      {open?.kind === 'upload' || open?.kind === 'copy' ? (
        <VersionEditor key={open.kind} file={file} open={open} onDone={close} />
      ) : (
        <AddRow
          label="Upload a version"
          onAdd={() => setOpen({kind: 'upload'})}
        />
      )}
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${asked?.name ?? 'the version'}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove version"
        onConfirm={async () => {
          try {
            if (asked) await removeVersion.mutateAsync({id: asked.id});
          } catch (e) {
            setError(messageOf(e));
          }
          setAsking(false);
        }}
      >
        tukod’s copy of it is deleted for good. The file you uploaded it from
        stays.
      </ConfirmDialog>
    </>
  );
}

interface VersionEditorProps {
  file: ProjectFile;
  open: Exclude<Open, {kind: 'content'}>;
  /** Saved or given up: it closes. */
  onDone: () => void;
}

/** A version's name, and for an upload, the file it is. */
function VersionEditor({file, open, onDone}: VersionEditorProps) {
  const {addVersion, renameVersion} = useFileChanges(file.projectId);
  const pickFile = usePickFile();
  const [upload, setUpload] = useState('');
  const [name, setName] = useState(
    open.kind === 'rename' ? open.version.name : '',
  );
  const [error, setError] = useState<string | null>(null);

  async function choose(): Promise<void> {
    try {
      const picked = await pickFile.mutateAsync({});
      if (picked === null) return;
      setUpload(picked);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function confirm(): Promise<void> {
    try {
      if (open.kind === 'rename') {
        await renameVersion.mutateAsync({id: open.version.id, name});
      } else {
        await addVersion.mutateAsync({
          fileId: file.id,
          name,
          source:
            open.kind === 'copy'
              ? {copyOf: open.of.id}
              : {upload: upload.trim()},
        });
      }
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={FileText}
      indent
      hint={
        {
          upload: `A task with it has it as ${file.path}`,
          copy: `Starts as a copy of ${open.kind === 'copy' ? open.of.name : ''}`,
          rename: '',
        }[open.kind]
      }
      confirmLabel={
        {upload: 'Upload', copy: 'Duplicate', rename: 'Rename'}[open.kind]
      }
      confirmDisabled={
        name.trim() === '' || (open.kind === 'upload' && upload.trim() === '')
      }
      onConfirm={confirm}
      onCancel={onDone}
    >
      {open.kind === 'upload' && (
        <TextField
          label="File"
          value={upload}
          onValueChange={value => {
            setUpload(value);
            setError(null);
          }}
          mono
          autoFocus
          action={
            <TextAction icon={FolderOpen} kind="link" onClick={choose}>
              Choose…
            </TextAction>
          }
        />
      )}
      <TextField
        label="Name"
        value={name}
        onValueChange={value => {
          setName(value);
          setError(null);
        }}
        placeholder="Test"
        error={error}
        autoFocus={open.kind !== 'upload'}
      />
    </ListEditor>
  );
}

interface ContentProps {
  file: ProjectFile;
  /** The version; `null` for Default, which is only to read. */
  id: string | null;
  onDone: () => void;
}

/** What is in a version, under its row: its text, to change in place, or how large it is. */
function Content({file, id, onDone}: ContentProps) {
  const {data, error} = useVersionContent(file.id, id);
  const quiet = 'flex min-h-row items-center pr-20 pl-40 text-small';
  if (error) {
    return (
      <p role="alert" className={`${quiet} text-failed`}>
        {messageOf(error)}
      </p>
    );
  }
  if (data === undefined) return null;
  if (data.text === null) {
    return (
      <p className={`${quiet} text-faint`}>
        It isn’t text, so there is nothing to show: {sizeOf(data.size)}.
      </p>
    );
  }
  if (id === null) {
    return (
      <pre
        aria-label="Default"
        className="overflow-x-auto bg-sunken py-10 pr-20 pl-40 font-mono text-small text-muted select-text"
      >
        {data.text}
      </pre>
    );
  }
  return <TextEditor file={file} id={id} text={data.text} onDone={onDone} />;
}

function TextEditor({
  file,
  id,
  text,
  onDone,
}: {
  file: ProjectFile;
  id: string;
  text: string;
  onDone: () => void;
}) {
  const {saveVersion} = useFileChanges(file.projectId);
  const [value, setValue] = useState(text);
  const [error, setError] = useState<string | null>(null);
  return (
    <ListEditor
      icon={FileText}
      indent
      confirmLabel="Save"
      confirmDisabled={value === text}
      onConfirm={async () => {
        try {
          await saveVersion.mutateAsync({id, content: {text: value}});
          onDone();
        } catch (e) {
          setError(messageOf(e));
        }
      }}
      onCancel={onDone}
    >
      <TextField
        label="What is in it"
        value={value}
        onValueChange={setValue}
        error={error}
        mono
        multiline
        boxed
        autoFocus
      />
    </ListEditor>
  );
}
