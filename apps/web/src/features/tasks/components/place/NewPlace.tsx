import {useNavigate} from '@tanstack/react-router';
import {
  EditPanel,
  type Impact,
  Properties,
  Property,
  SplitLayout,
  TextField,
} from '@tukod/ui';
import {useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useUpdateTask} from '../../api/tasks';
import {withPlace} from '../../utils/task/scope';
import {LinkedTask} from '../task/TaskLinks';
import {ImpactProperty} from './PlaceProperties';

/** A place to add: its page with nothing in it yet, ready to type the folder or file. */
export function NewPlace({task}: {task: Task}) {
  const update = useUpdateTask(task);
  const navigate = useNavigate();
  const [module, setModule] = useState('');
  // Most often in the same app as the one before it.
  const [scope, setScope] = useState(task.scope.at(-1)?.scope ?? '');
  const [changes, setChanges] = useState('');
  const [notes, setNotes] = useState('');
  const [impact, setImpact] = useState<Impact>('low');
  const [refusal, setRefusal] = useState<string | null>(null);
  const params = {projectId: task.projectId, taskId: task.id};
  const ready = [module, scope, changes].every(words => words.trim() !== '');

  async function add(): Promise<void> {
    const added = withPlace(task.scope, {
      scope: scope.trim(),
      module: module.trim(),
      changes: changes.trim(),
      impact,
      notes: notes.trim(),
    });
    try {
      await update.mutateAsync({id: task.id, scope: added.scope});
      await navigate({
        to: '/projects/$projectId/tasks/$taskId/scope/$place',
        params: {...params, place: added.number},
        replace: true,
      });
    } catch (error) {
      setRefusal(messageOf(error));
    }
  }

  return (
    <SplitLayout
      label="New place"
      side={
        <Properties>
          <ImpactProperty impact={impact} onChange={setImpact} />
          <Property label="Task">
            <div>
              <LinkedTask projectId={task.projectId} task={task} />
            </div>
          </Property>
        </Properties>
      }
    >
      <EditPanel
        label="Add a place"
        hint="Notes are optional"
        confirmLabel="Add"
        confirmDisabled={!ready}
        onConfirm={add}
        onCancel={() =>
          void navigate({
            to: '/projects/$projectId/tasks/$taskId',
            params,
            search: {tab: 'scope'},
          })
        }
        error={refusal}
        className="gap-20 bg-transparent p-0"
      >
        <TextField
          label="Module"
          mono
          value={module}
          onValueChange={setModule}
          placeholder="Folder or file"
          autoFocus
        />
        <TextField
          label="Scope"
          mono
          value={scope}
          onValueChange={setScope}
          placeholder="App or repo"
        />
        <TextField
          label="Changes"
          multiline
          tags
          enterSaves
          value={changes}
          onValueChange={setChanges}
          placeholder="What changes there"
        />
        <TextField
          label="Notes"
          multiline
          tags
          enterSaves
          value={notes}
          onValueChange={setNotes}
          placeholder="What could break, or is good to know"
        />
      </EditPanel>
    </SplitLayout>
  );
}
