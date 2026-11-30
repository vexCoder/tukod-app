import {useNavigate} from '@tanstack/react-router';
import {
  Dialog,
  Icon,
  IconButton,
  Segmented,
  TextAction,
  TextField,
} from '@tukod/ui';
import {Folder, FolderGit2, FolderOpen, FolderPlus, X} from 'lucide-react';
import {useState} from 'react';
import {usePickFolder} from '../../api/projects';
import {messageOf} from '@/lib/api';
import {useDialogs} from '@/stores/dialogs';
import {
  useAddProject,
  useCreateProject,
  useInspectFolder,
} from '../../api/projects';
import {
  defaultBaseBranch,
  folderName,
  suggestKey,
  withFolder,
  withoutFolder,
} from '../../utils/list/folders';

type Kind = 'existing' | 'new';

const KINDS = [
  {value: 'existing', label: 'Existing repo', icon: FolderGit2},
  {value: 'new', label: 'New project', icon: FolderPlus},
] as const;

interface Draft {
  kind: Kind;
  folder: string;
  name: string;
  key: string;
  baseBranch: string;
  folders: string[];
}

const EMPTY: Draft = {
  kind: 'existing',
  folder: '',
  name: '',
  key: '',
  baseBranch: '',
  folders: [],
};

/** Adds a project from a repo, or makes a new repo for one. Opens from the rail's +. */
export function AddProjectDialog() {
  const open = useDialogs(s => s.addProject);
  const close = useDialogs(s => s.close);
  return open ? <AddProjectForm onClose={close} /> : null;
}

function AddProjectForm({onClose}: {onClose: () => void}) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();
  const pickFolder = usePickFolder();
  const inspect = useInspectFolder();
  const add = useAddProject();
  const create = useCreateProject();
  const edit = (change: Partial<Draft>) => setDraft(d => ({...d, ...change}));

  /** Picks the project's folder; an existing repo's name and branch come with it. */
  async function choose(): Promise<void> {
    setError(null);
    try {
      const folder = await pickFolder.mutateAsync();
      if (folder === null) return;
      if (draft.kind === 'new') {
        edit({folder, name: draft.name || folderName(folder)});
        return;
      }
      const {root, branches} = await inspect(folder);
      edit({
        folder: root,
        name: folderName(root),
        baseBranch: defaultBaseBranch(branches),
      });
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function addFolder(): Promise<void> {
    setError(null);
    try {
      const folder = await pickFolder.mutateAsync();
      if (folder !== null) edit({folders: withFolder(draft.folders, folder)});
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function confirm(): Promise<void> {
    setError(null);
    const input = {
      folder: draft.folder,
      baseBranch: draft.baseBranch.trim(),
      name: draft.name,
      ...(draft.key.trim() !== '' && {key: draft.key.trim()}),
      folders: draft.folders,
    };
    try {
      const project = await (draft.kind === 'new'
        ? create.mutateAsync(input)
        : add.mutateAsync(input));
      onClose();
      await navigate({
        to: '/projects/$projectId',
        params: {projectId: project.id},
      });
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const key = draft.key.trim() || suggestKey(draft.name);
  return (
    <Dialog
      open
      onOpenChange={next => {
        if (!next) onClose();
      }}
      title="Add project"
      confirmLabel="Add project"
      onConfirm={confirm}
      confirmDisabled={
        draft.folder === '' ||
        draft.name.trim() === '' ||
        draft.baseBranch.trim() === ''
      }
      note={draft.name.trim() && `Its tasks are ${key}-1, ${key}-2…`}
    >
      <Segmented
        label="Kind"
        hideLabel
        options={KINDS}
        value={draft.kind}
        onValueChange={kind =>
          setDraft({...EMPTY, kind, baseBranch: kind === 'new' ? 'main' : ''})
        }
      />
      <TextField
        label="Folder"
        mono
        value={draft.folder}
        onValueChange={folder => edit({folder})}
        placeholder={
          draft.kind === 'new'
            ? 'A folder that isn’t a repo yet'
            : 'A folder in a git repo'
        }
        error={error}
        action={
          <TextAction icon={FolderOpen} kind="link" onClick={choose}>
            Choose…
          </TextAction>
        }
      />
      <div className="flex gap-16">
        <TextField
          label="Name"
          value={draft.name}
          onValueChange={name => edit({name})}
          className="flex-1"
        />
        <TextField
          label="Key"
          mono
          value={draft.key}
          placeholder={suggestKey(draft.name)}
          onValueChange={value => edit({key: value.toUpperCase()})}
          className="w-120"
        />
      </div>
      <TextField
        label="Base branch"
        mono
        value={draft.baseBranch}
        onValueChange={baseBranch => edit({baseBranch})}
        hint={
          draft.baseBranch.trim()
            ? `Each task branches from ${draft.baseBranch.trim()} into its own worktree.`
            : 'The branch each task branches from.'
        }
      />
      <div className="flex flex-col gap-4">
        <span className="text-caption text-faint">Other folders</span>
        {draft.folders.length > 0 && (
          <ul aria-label="Other folders">
            {draft.folders.map(folder => (
              <li key={folder} className="flex items-center gap-10 py-6">
                <Icon icon={Folder} size={14} className="text-muted" />
                <span className="min-w-0 flex-1 truncate font-mono text-small text-fg-soft">
                  {folder}
                </span>
                <IconButton
                  icon={X}
                  label={`Remove ${folder}`}
                  onClick={() =>
                    edit({folders: withoutFolder(draft.folders, folder)})
                  }
                />
              </li>
            ))}
          </ul>
        )}
        <TextAction kind="add" icon={FolderPlus} onClick={addFolder}>
          Add folder
        </TextAction>
      </div>
    </Dialog>
  );
}
