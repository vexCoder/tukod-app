import {EditPanel, TextField} from '@tukod/ui';
import {useState} from 'react';
import {type CodeComment, messageOf, type Task} from '@/lib/api';
import {useAnswerer, useDoers, useRequestChanges} from '../../api/activity';
import {changesOf, toldOf, willDo} from '../../utils/changes/notes';

export interface RequestPanelProps {
  task: Pick<Task, 'id' | 'projectId'>;
  /** The work item picked, which what is written is about; `null` for the whole task. */
  about: number | null;
  /** The comments that go with it. */
  notes: readonly CodeComment[];
  /** The files as the diff shows them, to put the comments in order. */
  paths: readonly string[];
  /** The task's work items, by number. */
  items: readonly number[];
  /** An agent has worked on the task, and it is in a column where it can be told more. */
  started: boolean;
  /** It was asked for. */
  onAsked: () => void;
  onCancel: () => void;
}

/**
 * Asks for changes: a few words about the work item picked, or the whole
 * task, with every open comment on the task's changes. It says who that goes to
 * and what they do again before it's sent.
 */
export function RequestPanel({
  task,
  about,
  notes,
  paths,
  items,
  started,
  onAsked,
  onCancel,
}: RequestPanelProps) {
  const request = useRequestChanges(task);
  const [text, setText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const asked = changesOf(notes, text, about, {paths, items});
  const doers = useDoers(task.id);
  const answerer = useAnswerer(task.id) ?? null;
  const does = willDo(asked, {
    notes: notes.length,
    written: text.trim() !== '',
    told: started ? toldOf(asked, doers, answerer) : null,
  });
  return (
    <EditPanel
      label="Request changes"
      confirmLabel={
        notes.length > 0
          ? `Request changes, ${notes.length}`
          : 'Request changes'
      }
      hint={does || 'Write what should change, or comment on the lines'}
      confirmDisabled={does === ''}
      error={error}
      onConfirm={async () => {
        setError(null);
        try {
          await request.mutateAsync({
            taskId: task.id,
            ...asked,
            ...(notes.length > 0 && {comments: notes.map(n => n.number)}),
          });
          onAsked();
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
            ? 'Anything besides your comments'
            : 'Like “Read the timeout from the settings”'
        }
        multiline
        autoFocus
      />
    </EditPanel>
  );
}
