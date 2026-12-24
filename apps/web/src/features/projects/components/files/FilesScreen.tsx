import {
  AddRow,
  Button,
  ConfirmDialog,
  EmptyState,
  Icon,
  ListEditor,
  ListGroup,
  ListLayout,
  MoreMenu,
  PageTitle,
  SlideIn,
  SlideList,
  TextAction,
  TextField,
} from '@tukod/ui';
import {File, Files, FolderOpen, Plus, X} from 'lucide-react';
import {useState} from 'react';
import {useFiles} from '@/api/files';
import {useProject} from '@/api/projects';
import {ScreenBar} from '@/components/layout/bar-slots';
import {messageOf, type ProjectFile} from '@/lib/api';
import {useAsked} from '@/stores/asks';
import {useFileChanges} from '../../api/files';
import {usePickFile} from '../../api/projects';
import {FileVersions} from './FileVersions';

/**
 * The files git ignores that the project's tasks get besides their .env,
 * like a key, each opening to its versions.
 */
export function FilesScreen({projectId}: {projectId: string}) {
  const {data: files} = useFiles(projectId);
  const {removeFile} = useFileChanges(projectId);
  const [adding, setAdding] = useState(false);
  /** The file whose removal was last asked about; kept while the question closes. */
  const [asked, setAsked] = useState<ProjectFile | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useAsked('add-file', projectId, () => setAdding(true));
  const added = asked?.versions.length ?? 0;

  return (
    <>
      <ScreenBar>
        <PageTitle title="Files" count={files.length}>
          <span className="text-small text-faint">
            · each task gets a copy of these at the same path
          </span>
        </PageTitle>
      </ScreenBar>
      <ListLayout
        notice={error}
        empty={
          files.length === 0 &&
          !adding && (
            <EmptyState
              icon={Files}
              title="No files yet"
              action={
                <Button
                  kind="primary"
                  icon={Plus}
                  onClick={() => setAdding(true)}
                >
                  Add file
                </Button>
              }
            >
              Files git ignores, like a key, don’t reach a task on their own.
              The ones here do, in the version you pick.
            </EmptyState>
          )
        }
      >
        <SlideList>
          {files.map(file => (
            <SlideIn key={file.id}>
              <ListGroup
                icon={<Icon icon={File} className="text-muted" />}
                title={file.path}
                mono
                count={1 + file.versions.length}
                actions={
                  <MoreMenu
                    label={`${file.path}'s actions`}
                    small
                    actions={[
                      {
                        label: 'Remove…',
                        icon: X,
                        danger: true,
                        onSelect: () => {
                          setError(null);
                          setAsked(file);
                          setAsking(true);
                        },
                      },
                    ]}
                  />
                }
              >
                <FileVersions file={file} />
              </ListGroup>
            </SlideIn>
          ))}
        </SlideList>
        {adding ? (
          <AddFile projectId={projectId} onDone={() => setAdding(false)} />
        ) : (
          files.length > 0 && (
            <AddRow label="Add file" onAdd={() => setAdding(true)} />
          )
        )}
      </ListLayout>
      <ConfirmDialog
        open={asking}
        onOpenChange={setAsking}
        title={`Remove ${asked?.path ?? 'the file'}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove file"
        onConfirm={async () => {
          try {
            if (asked) await removeFile.mutateAsync({id: asked.id});
          } catch (e) {
            setError(messageOf(e));
          }
          setAsking(false);
        }}
      >
        New tasks no longer get it
        {added === 0
          ? '.'
          : `, and the ${added === 1 ? 'version' : `${added} versions`} you added ${added === 1 ? 'is' : 'are'} deleted for good.`}{' '}
        The one in the project’s folder stays.
      </ConfirmDialog>
    </>
  );
}

/** A file's path, typed or chosen in place. */
function AddFile({
  projectId,
  onDone,
}: {
  projectId: string;
  /** Added or given up: it closes. */
  onDone: () => void;
}) {
  const {data: project} = useProject(projectId);
  const {addFile} = useFileChanges(projectId);
  const pickFile = usePickFile();
  const [path, setPath] = useState('');
  const [error, setError] = useState<string | null>(null);

  async function choose(): Promise<void> {
    try {
      const picked = await pickFile.mutateAsync({
        ...(project && {folder: project.path}),
      });
      if (picked === null) return;
      setPath(picked);
      setError(null);
    } catch (e) {
      setError(messageOf(e));
    }
  }

  async function add(): Promise<void> {
    try {
      await addFile.mutateAsync({projectId, path});
      onDone();
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <ListEditor
      icon={File}
      hint="It doesn't have to be there yet"
      confirmLabel="Add"
      confirmDisabled={path.trim() === ''}
      onConfirm={add}
      onCancel={onDone}
    >
      <TextField
        label="Path in the project"
        value={path}
        onValueChange={value => {
          setPath(value);
          setError(null);
        }}
        placeholder="config/service-account.json"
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
