import {Select} from '@tukod/ui';
import {useState} from 'react';
import {messageOf} from '@/lib/api';
import {useUseWorkflow, useWorkflowChoices} from '../../api/board';

export interface WorkflowPickerProps {
  projectId: string;
  /** The workflow the project uses now. `null` for none. */
  value: string | null;
  /** Why it couldn't switch; `null` as it tries again. */
  onError: (message: string | null) => void;
}

/**
 * The saved workflow the project's board runs on. Picking another moves
 * its tasks to that one's columns, by name.
 */
export function WorkflowPicker({
  projectId,
  value,
  onError,
}: WorkflowPickerProps) {
  const {data: workflows} = useWorkflowChoices();
  const use = useUseWorkflow(projectId);
  // The one picked, until the switch is through or refused.
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <Select
      quiet
      label="Workflow"
      placeholder="Pick a workflow"
      options={workflows.map(w => ({value: w.id, label: w.name}))}
      value={picked ?? value}
      onValueChange={workflowId => {
        onError(null);
        setPicked(workflowId);
        use
          .mutateAsync({projectId, workflowId})
          .catch((e: unknown) => onError(messageOf(e)))
          .finally(() => setPicked(null));
      }}
    />
  );
}
