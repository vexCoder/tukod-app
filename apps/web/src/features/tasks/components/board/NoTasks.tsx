import {Button, EmptyState} from '@tukod/ui';
import {ListChecks, Plus} from 'lucide-react';
import {useDialogs} from '@/stores/dialogs';

/** A project with no tasks: how to make its first. */
export function NoTasks({
  projectId,
  size,
}: {
  projectId: string;
  /** In a column of the board, rather than on a page. */
  size?: 'column';
}) {
  const openNewTask = useDialogs(s => s.openNewTask);
  return (
    <EmptyState
      size={size}
      icon={ListChecks}
      title="No tasks yet"
      action={
        <Button
          kind="primary"
          icon={Plus}
          onClick={() => openNewTask(projectId)}
        >
          New task
        </Button>
      }
    >
      Add one, or ask Claude in the chat to plan it with you.
    </EmptyState>
  );
}
