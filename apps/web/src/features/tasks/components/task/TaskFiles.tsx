import {Property, Select} from '@tukod/ui';
import {useState} from 'react';
import {useEnvs, useFiles} from '@/api/files';
import {type BoardTask, messageOf} from '@/lib/api';
import {useSetFiles} from '../../api/tasks';
import {useLockedBy} from '../../hooks/read-only';
import {
  DEFAULT,
  pickable,
  pickedBy,
  versionOptions,
} from '../../utils/files/picks';

/**
 * Which env the task has, and which version of each file, with who picked
 * it. There only once the project has more than its own to pick from.
 */
export function TaskFiles({task}: {task: BoardTask}) {
  const {data: envs} = useEnvs(task.projectId);
  const files = pickable(useFiles(task.projectId).data);
  const set = useSetFiles(task);
  const [error, setError] = useState<string | null>(null);
  // Nothing goes in a folder that is gone.
  const locked = useLockedBy() !== null || task.worktreePath === null;
  if (envs.length === 0 && files.length === 0) return null;

  async function pick(
    picked: Omit<Parameters<typeof set.mutateAsync>[0], 'id'>,
  ): Promise<void> {
    setError(null);
    try {
      await set.mutateAsync({id: task.id, ...picked});
    } catch (e) {
      setError(messageOf(e));
    }
  }
  const idOf = (value: string) => (value === DEFAULT ? null : value);

  return (
    <>
      {envs.length > 0 && (
        <Property label="Env">
          <Picker
            label="Env"
            added={envs}
            value={task.envId}
            by={pickedBy(task.envBy)}
            locked={locked}
            onPick={value => pick({envId: idOf(value)})}
          />
        </Property>
      )}
      {files.length > 0 && (
        <Property label="Files">
          <ul className="flex flex-col gap-10">
            {files.map(file => {
              const picked = task.filePicks.find(p => p.fileId === file.id);
              return (
                <li key={file.id} className="flex flex-col gap-4">
                  <span className="font-mono text-small break-all text-muted">
                    {file.path}
                  </span>
                  <Picker
                    label={file.path}
                    added={file.versions}
                    value={picked?.versionId ?? null}
                    by={pickedBy(picked?.by ?? null)}
                    locked={locked}
                    onPick={value =>
                      pick({files: [{fileId: file.id, versionId: idOf(value)}]})
                    }
                  />
                </li>
              );
            })}
          </ul>
        </Property>
      )}
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </>
  );
}

interface PickerProps {
  label: string;
  added: ReadonlyArray<{id: string; name: string}>;
  /** The one it has. `null` for Default. */
  value: string | null;
  /** Who picked it, in words. */
  by: string | null;
  /** The task takes no changes: it only says which it has. */
  locked: boolean;
  onPick: (value: string) => void;
}

function Picker({label, added, value, by, locked, onPick}: PickerProps) {
  const options = versionOptions(added);
  const picked = value ?? DEFAULT;
  if (locked) {
    return (
      <p className="text-body text-muted">
        {options.find(o => o.value === picked)?.label}
      </p>
    );
  }
  return (
    <Select
      label={label}
      options={options}
      value={picked}
      onValueChange={onPick}
      boxed
      {...(by !== null && {hint: by})}
    />
  );
}
