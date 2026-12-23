import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {Dialog, Icon, Segmented, Select, TextField} from '@tukod/ui';
import {CircleX} from 'lucide-react';
import {Suspense, useState} from 'react';
import {useEnvs, useFiles} from '@/api/files';
import {useProject} from '@/api/projects';
import {useTasks} from '@/api/tasks';
import {messageOf, type TaskType} from '@/lib/api';
import {useDialogs} from '@/stores/dialogs';
import {TASKS_PAGES} from '@/stores/places';
import {useCreateTask} from '../../api/tasks';
import {nextKey} from '../../utils/board/board';
import {TASK_TYPES} from '../../utils/board/filters';
import {DEFAULT, pickable, versionOptions} from '../../utils/files/picks';

const TYPES = TASK_TYPES.map(type => ({value: type, label: type}));

/**
 * A new task for the project the dialogs' store names: its title, type,
 * goal and scope. Opens from the sidebar's + and the board's New task.
 */
export function NewTaskDialog() {
  const projectId = useDialogs(s => s.newTaskFor);
  const close = useDialogs(s => s.close);
  // Kept while it closes, so it fades out with what was typed; each opening
  // starts empty.
  const [shown, setShown] = useState<{
    projectId: string;
    times: number;
    open: boolean;
  }>();
  if (projectId !== null && (!shown?.open || shown.projectId !== projectId)) {
    setShown({projectId, times: (shown?.times ?? 0) + 1, open: true});
  } else if (projectId === null && shown?.open) {
    setShown({...shown, open: false});
  }
  if (shown === undefined) return null;
  return (
    <Suspense fallback={null}>
      <NewTaskForm
        key={shown.times}
        projectId={shown.projectId}
        open={projectId !== null}
        onClose={close}
      />
    </Suspense>
  );
}

interface Draft {
  title: string;
  type: TaskType;
  goal: string;
  scope: string;
  /** `null` for Default. */
  envId: string | null;
  /** The version of each file that isn't Default, by the file's id. */
  versions: Record<string, string>;
}

function NewTaskForm({
  projectId,
  open,
  onClose,
}: {
  projectId: string;
  open: boolean;
  onClose: () => void;
}) {
  const {data: project} = useProject(projectId);
  const {data: tasks} = useTasks(projectId);
  const {data: envs} = useEnvs(projectId);
  const files = pickable(useFiles(projectId).data);
  const create = useCreateTask();
  const navigate = useNavigate();
  const onTasks = useOnTasks(projectId);
  const [draft, setDraft] = useState<Draft>(() => ({
    title: '',
    type: 'feat',
    goal: '',
    scope: '',
    envId: null,
    versions: {},
  }));
  const [error, setError] = useState<string | null>(null);
  const edit = (change: Partial<Draft>) => setDraft(d => ({...d, ...change}));

  async function confirm(): Promise<void> {
    setError(null);
    const goal = draft.goal.trim();
    const scope = draft.scope.trim();
    try {
      const task = await create.mutateAsync({
        projectId,
        title: draft.title,
        type: draft.type,
        ...(goal !== '' && {goal}),
        ...(scope !== '' && {scope}),
        ...(draft.envId !== null && {envId: draft.envId}),
        ...(Object.keys(draft.versions).length > 0 && {
          files: Object.entries(draft.versions).map(([fileId, versionId]) => ({
            fileId,
            versionId,
          })),
        }),
      });
      onClose();
      // On the board or the list, it slides in behind the dialog.
      if (!onTasks) {
        await navigate({
          to: '/projects/$projectId/tasks/$taskId',
          params: {projectId, taskId: task.id},
        });
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={next => {
        if (!next) onClose();
      }}
      title="New task"
      confirmLabel="Add task"
      onConfirm={confirm}
      confirmDisabled={draft.title.trim() === ''}
      note={
        project &&
        `It becomes ${nextKey(project.key, tasks)}, in its own worktree.`
      }
    >
      {/* React Bits: Click Spark on Add task comes with the dialog's primary button. */}
      <TextField
        label="Title"
        value={draft.title}
        onValueChange={title => edit({title})}
        autoFocus
      />
      <Segmented
        label="Type"
        mono
        options={TYPES}
        value={draft.type}
        onValueChange={type => edit({type})}
      />
      <TextField
        label="Goal"
        value={draft.goal}
        onValueChange={goal => edit({goal})}
        hint="Optional: what is true once it’s done."
      />
      <TextField
        label="Scope"
        value={draft.scope}
        onValueChange={scope => edit({scope})}
        placeholder="What’s in it, and what isn’t"
        hint="Optional."
      />
      {/* Only once there is more than the project's own to pick from. */}
      {envs.length > 0 && (
        <Select
          label="Env"
          options={versionOptions(envs)}
          value={draft.envId ?? DEFAULT}
          onValueChange={id => edit({envId: id === DEFAULT ? null : id})}
        />
      )}
      {files.map(file => (
        <Select
          key={file.id}
          label={file.path}
          options={versionOptions(file.versions)}
          value={draft.versions[file.id] ?? DEFAULT}
          onValueChange={id => {
            const {[file.id]: _, ...others} = draft.versions;
            edit({
              versions: id === DEFAULT ? others : {...others, [file.id]: id},
            });
          }}
        />
      ))}
      {error && (
        <p
          role="alert"
          className="flex items-center gap-6 text-small text-failed"
        >
          <Icon icon={CircleX} size={12} />
          {error}
        </p>
      )}
    </Dialog>
  );
}

/** Whether the project's board, or its list, is the screen shown. */
function useOnTasks(projectId: string): boolean {
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const params = useParams({strict: false});
  return (
    (routeId === TASKS_PAGES.board || routeId === TASKS_PAGES.list) &&
    params.projectId === projectId
  );
}
