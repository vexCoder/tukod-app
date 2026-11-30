import {
  GLIDE,
  Icon,
  IconButton,
  ListEditor,
  ListGroup,
  ListRow,
  PageTitle,
  RowMeta,
  SPRING,
  TextAction,
  TextField,
  WindowCell,
} from '@tukod/ui';
import {
  Folder,
  FolderGit2,
  FolderOpen,
  FolderPlus,
  GitBranch,
  GripVertical,
  Plus,
  X,
} from 'lucide-react';
import {AnimatePresence, Reorder, useDragControls} from 'motion/react';
import {type KeyboardEvent, useRef, useState} from 'react';
import {ScreenBar} from '@/components/layout/bar-slots';
import {useProject, usePickFolder} from '@/features/projects/api/projects';
import {
  movedFolder,
  withFolder,
  withoutFolder,
} from '@/features/projects/utils/folders';
import {messageOf, type Project} from '@/lib/api';
import {useSetFolders} from '../api/folders';
import {folderRefusal} from '../utils/adding';

/** Where the project's agents work: its repo, then its other folders, in order. */
export function FoldersScreen({projectId}: {projectId: string}) {
  const {data: project} = useProject(projectId);
  // The project's layout shows that it is gone.
  return project ? <Folders project={project} /> : null;
}

function Folders({project}: {project: Project}) {
  const setFolders = useSetFolders(project.id);
  const [adding, setAdding] = useState(false);
  /** The order while a folder is dragged or its move is saved. */
  const [moving, setMoving] = useState<string[] | null>(null);
  const latest = useRef<string[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const folders = moving ?? project.folders;

  /** Saves the folders in this order, showing it at once; a refusal puts them back. */
  async function save(next: string[]): Promise<void> {
    setError(null);
    setMoving(next);
    try {
      await setFolders(next);
    } catch (e) {
      setError(messageOf(e));
    } finally {
      latest.current = null;
      setMoving(null);
    }
  }

  function dragTo(next: string[]): void {
    latest.current = next;
    setMoving(next);
  }

  function dropped(): void {
    const next = latest.current;
    if (next === null) return;
    if (next.join('\n') === project.folders.join('\n')) {
      latest.current = null;
      setMoving(null);
      return;
    }
    void save(next);
  }

  return (
    <>
      <ScreenBar
        cells={
          <WindowCell
            icon={Plus}
            label="Add folder"
            tone="accent"
            onClick={() => setAdding(true)}
          />
        }
      >
        <PageTitle title="Folders" count={1 + project.folders.length}>
          <span className="text-small text-faint">
            · where Claude Code works
          </span>
        </PageTitle>
      </ScreenBar>
      <div className="flex flex-col pt-6 pb-20">
        <ListGroup
          icon={<Icon icon={FolderGit2} className="text-muted" />}
          title="Repo"
          count={1}
        >
          <ListRow
            icon={<Icon icon={Folder} className="text-muted" />}
            title={project.path}
            mono
            line={
              <span className="truncate text-small text-faint">
                Claude Code starts here; each task gets a worktree from{' '}
                {project.baseBranch}
              </span>
            }
            meta={
              <RowMeta icon={GitBranch} mono>
                {project.baseBranch}
              </RowMeta>
            }
            className="pl-40"
          />
        </ListGroup>
        <ListGroup
          icon={<Icon icon={Folder} className="text-muted" />}
          title="Other folders"
          count={folders.length}
          note="in this order; tukod only hands them over"
        >
          <Reorder.Group
            as="div"
            axis="y"
            values={folders}
            onReorder={dragTo}
            aria-label="Other folders"
            role="list"
          >
            <AnimatePresence initial={false}>
              {folders.map((folder, at) => (
                <FolderRow
                  key={folder}
                  folder={folder}
                  onDrop={dropped}
                  onMove={by => {
                    const to = at + by;
                    if (to >= 0 && to < folders.length) {
                      void save(movedFolder(folders, at, to));
                    }
                  }}
                  onRemove={() => save(withoutFolder(folders, folder))}
                />
              ))}
            </AnimatePresence>
          </Reorder.Group>
          {folders.length === 0 && !adding && (
            <p className="flex h-row items-center pl-40 text-small text-faint">
              None yet. Claude Code works only in the repo.
            </p>
          )}
          {adding && (
            <AddFolder
              project={project}
              onAdd={next => setFolders(next)}
              onDone={() => setAdding(false)}
            />
          )}
        </ListGroup>
        {error && (
          <p role="alert" className="px-40 py-8 text-small text-failed">
            {error}
          </p>
        )}
      </div>
    </>
  );
}

interface FolderRowProps {
  folder: string;
  /** Let go after dragging it. */
  onDrop: () => void;
  /** Moves it one place up (-1) or down (1). */
  onMove: (by: -1 | 1) => void;
  onRemove: () => unknown;
}

/**
 * One of the other folders. Dragged by its handle, the others make room
 * and it settles where it is let go; the arrow keys on its handle move it
 * one place.
 */
function FolderRow({folder, onDrop, onMove, onRemove}: FolderRowProps) {
  const controls = useDragControls();

  function keyDown(event: KeyboardEvent<HTMLButtonElement>): void {
    const by = {ArrowUp: -1, ArrowDown: 1}[event.key] as -1 | 1 | undefined;
    if (by === undefined) return;
    event.preventDefault();
    // Keyed by its folder, the row moves with its handle, which keeps the focus.
    onMove(by);
  }

  return (
    <Reorder.Item
      as="div"
      role="listitem"
      value={folder}
      dragListener={false}
      dragControls={controls}
      onDragEnd={onDrop}
      initial={{opacity: 0, y: 8}}
      animate={{opacity: 1, y: 0}}
      exit={{opacity: 0, transition: {duration: 0.12}}}
      transition={{...GLIDE, layout: SPRING}}
      className="relative bg-app"
    >
      <ListRow
        icon={
          <button
            type="button"
            aria-label={`Move ${folder}`}
            aria-keyshortcuts="ArrowUp ArrowDown"
            onPointerDown={event => controls.start(event)}
            onKeyDown={keyDown}
            className="relative z-1 inline-flex cursor-grab touch-none text-muted outline-none focus-visible:text-fg active:cursor-grabbing"
          >
            <Icon
              icon={Folder}
              className="group-focus-within:hidden group-hover:hidden"
            />
            <Icon
              icon={GripVertical}
              className="hidden group-focus-within:inline group-hover:inline"
            />
          </button>
        }
        title={folder}
        mono
        actions={
          <IconButton
            icon={X}
            size={14}
            label={`Remove ${folder}`}
            onClick={onRemove}
          />
        }
        className="pl-40"
      />
    </Reorder.Item>
  );
}

interface AddFolderProps {
  project: Project;
  /** Saves the folders with the new one at the end. */
  onAdd: (folders: string[]) => Promise<void>;
  /** Added or given up: it closes. */
  onDone: () => void;
}

/** Another folder typed or chosen in place; it goes last. */
function AddFolder({project, onAdd, onDone}: AddFolderProps) {
  const pickFolder = usePickFolder();
  const [folder, setFolder] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function choose(): Promise<void> {
    try {
      const picked = await pickFolder.mutateAsync();
      if (picked === null) return;
      setFolder(picked);
      setError(folderRefusal(project, picked));
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function add(): Promise<void> {
    const refused = folderRefusal(project, folder);
    if (refused !== null) {
      setError(refused);
      return;
    }
    try {
      await onAdd(withFolder(project.folders, folder.trim()));
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={FolderPlus}
      indent
      hint="It goes last; drag it to change the order"
      confirmLabel="Add"
      confirmDisabled={folder.trim() === ''}
      onConfirm={add}
      onCancel={onDone}
    >
      <TextField
        label="Folder"
        value={folder}
        onValueChange={value => {
          setFolder(value);
          setError(null);
        }}
        error={error}
        mono
        autoFocus
        action={
          <TextAction icon={FolderOpen} kind="link" onClick={choose}>
            Choose…
          </TextAction>
        }
      />
    </ListEditor>
  );
}
