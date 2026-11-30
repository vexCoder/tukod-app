import {useNavigate, useParams, useRouterState} from '@tanstack/react-router';
import {
  ColumnMark,
  Dialog,
  Icon,
  Segmented,
  Select,
  TextField,
} from '@tukod/ui';
import {CircleX} from 'lucide-react';
import {Suspense, useState} from 'react';
import {useProject} from '@/api/projects';
import {useTasks} from '@/api/tasks';
import {messageOf, type TaskType} from '@/lib/api';
import {useDialogs} from '@/stores/dialogs';
import {useCreateTask, useWorkflowChoices} from '../../api/tasks';
import {TASK_TYPES} from '../../utils/list/filters';
import {nextKey} from '../../utils/list/status';

const TYPES = TASK_TYPES.map(type => ({value: type, label: type}));

/**
 * A new task for the project the dialogs' store names: its title, type,
 * goal, scope and the workflow its board is copied from. Opens from the
 * sidebar's + and the Tasks list's New task.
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
  workflowId: string | null;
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
  const workflows = useWorkflowChoices();
  const create = useCreateTask();
  const navigate = useNavigate();
  const onList = useOnTasksList(projectId);
  const [draft, setDraft] = useState<Draft>(() => ({
    title: '',
    type: 'feat',
    goal: '',
    scope: '',
    workflowId: workflows[0]?.id ?? null,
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
        ...(draft.workflowId !== null && {workflowId: draft.workflowId}),
      });
      onClose();
      // On the list, the new task slides into Planning behind the dialog.
      if (!onList) {
        await navigate({
          to: '/projects/$projectId/tasks/$taskId/plan',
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
      {workflows.length > 0 && (
        <Select
          label="Workflow"
          options={workflows.map(workflow => ({
            value: workflow.id,
            label: workflow.name,
            before: (
              <>
                {workflow.colors.map((color, at) => (
                  <ColumnMark key={at} color={color} decorative />
                ))}
              </>
            ),
          }))}
          value={draft.workflowId}
          onValueChange={workflowId => edit({workflowId})}
          hint="Its board is copied from this workflow."
        />
      )}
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

/** Whether the project's Tasks list is the screen shown. */
function useOnTasksList(projectId: string): boolean {
  const routeId = useRouterState({select: s => s.matches.at(-1)?.routeId});
  const params = useParams({strict: false});
  return (
    routeId === '/projects/$projectId/tasks' && params.projectId === projectId
  );
}
