import {EditPanel, TextField} from '@tukod/ui';
import {useState} from 'react';
import {messageOf, type Task} from '@/lib/api';
import {useRequestChanges} from '../../api/activity';
import {changesOf, type ReviewNote, willDo} from '../../utils/changes/notes';

export interface RequestPanelProps {
  task: Pick<Task, 'id' | 'projectId'>;
  /** The work item picked, which what is written is about; `null` for the whole task. */
  about: number | null;
  /** The review notes that go with it. */
  notes: readonly ReviewNote[];
  /** The files as the diff shows them, to put the notes in order. */
  paths: readonly string[];
  /** The task's work items, by number. */
  items: readonly number[];
  /** It was asked for: why the work didn't start again, if it didn't. */
  onAsked: (refusal: string | null) => void;
  onCancel: () => void;
}

/**
 * Asks for changes: a few words about the work item picked, or the whole
 * task, with every review note. It says what that does before it's sent.
 */
export function RequestPanel({
  task,
  about,
  notes,
  paths,
  items,
  onAsked,
  onCancel,
}: RequestPanelProps) {
  const request = useRequestChanges(task);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const asked = changesOf(notes, text, about, {paths, items});
  const does = willDo(asked);
  return (
    <EditPanel
      label="Request changes"
      confirmLabel="Request changes"
      hint={does || 'Write what should change, or add notes on the lines'}
      confirmDisabled={does === ''}
      error={error}
      onConfirm={async () => {
        setError(null);
        try {
          const outcome = await request.mutateAsync({
            taskId: task.id,
            ...asked,
          });
          onAsked(outcome.refusal);
        } catch (e) {
          setError(messageOf(e));
        }
      }}
      onCancel={onCancel}
      className="mx-16 mt-8"
    >
      <TextField
        label={
          about === null ? 'What should change' : `What W${about} should change`
        }
        value={text}
        onValueChange={setText}
        placeholder={
          notes.length > 0
            ? 'Anything besides your notes'
            : 'Like “Read the timeout from the settings”'
        }
        multiline
        autoFocus
      />
    </EditPanel>
  );
}
