import {
  EditPanel,
  GoalItem,
  OverviewSection,
  SlideIn,
  SlideList,
  TextField,
} from '@tukod/ui';
import {useState} from 'react';
import {type Goal, messageOf} from '@/lib/api';
import {
  useAddGoal,
  useGoals,
  useRemoveGoal,
  useUpdateGoal,
} from '../../api/plan';
import {nextNumber} from '../../utils/task/questions';
import {useReadOnly} from '../../hooks/read-only';
import {AddAction, InPlace, Refusal} from './parts';

/** What is true once the task is done: its goals, each edited in place. */
export function Goals({taskId}: {taskId: string}) {
  const {data: goals} = useGoals(taskId);
  const readOnly = useReadOnly();
  const [adding, setAdding] = useState(false);
  const byNumber = [...goals].sort((a, b) => a.number - b.number);
  return (
    <OverviewSection
      title="Goals"
      count={goals.length > 0 ? String(goals.length) : undefined}
      onAdd={readOnly ? undefined : () => setAdding(true)}
      addOnHover
    >
      <SlideList>
        {byNumber.map(goal => (
          <SlideIn key={goal.id}>
            <GoalRow taskId={taskId} goal={goal} />
          </SlideIn>
        ))}
        {adding ? (
          <SlideIn key="adding" className="flex flex-col gap-6">
            <GoalEditor
              taskId={taskId}
              number={nextNumber(goals)}
              onDone={() => setAdding(false)}
            />
          </SlideIn>
        ) : (
          <SlideIn key="add">
            <AddAction
              always={goals.length === 0}
              onClick={() => setAdding(true)}
            >
              Add goal
            </AddAction>
          </SlideIn>
        )}
      </SlideList>
    </OverviewSection>
  );
}

function GoalRow({taskId, goal}: {taskId: string; goal: Goal}) {
  const remove = useRemoveGoal(taskId);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  return (
    <InPlace state={editing ? 'editing' : 'reading'}>
      {editing ? (
        <GoalEditor
          taskId={taskId}
          goal={goal}
          number={goal.number}
          onDone={() => setEditing(false)}
        />
      ) : (
        <>
          <GoalItem
            number={goal.number}
            text={goal.text}
            description={goal.description}
            {...(!readOnly && {
              onEdit: () => {
                setRefusal(null);
                setEditing(true);
              },
              onRemove: () =>
                remove
                  .mutateAsync({taskId, number: goal.number})
                  .catch((error: unknown) => setRefusal(messageOf(error))),
            })}
          />
          {refusal && <Refusal>{refusal}</Refusal>}
        </>
      )}
    </InPlace>
  );
}

/** A goal opened to edit, or a new one: its text, and what it means in more words. */
function GoalEditor({
  taskId,
  goal,
  number,
  onDone,
}: {
  taskId: string;
  goal?: Goal;
  number: number;
  onDone: () => void;
}) {
  const add = useAddGoal(taskId);
  const update = useUpdateGoal(taskId);
  const [text, setText] = useState(goal?.text ?? '');
  const [description, setDescription] = useState(goal?.description ?? '');
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = () =>
    (goal
      ? update.mutateAsync({taskId, number, text, description})
      : add.mutateAsync({taskId, text, description})
    ).then(onDone, (error: unknown) => setRefusal(messageOf(error)));
  return (
    <EditPanel
      label={goal ? `Edit G${number}` : `Add G${number}`}
      hint="Description is optional"
      confirmLabel={goal ? 'Save' : 'Add'}
      confirmDisabled={text.trim() === ''}
      onConfirm={save}
      onCancel={onDone}
      error={refusal}
      className="gap-10 px-12 py-10"
    >
      <TextField
        label="Goal"
        value={text}
        onValueChange={setText}
        placeholder="Something true once the task is done"
        autoFocus
      />
      <TextField
        label="Description"
        value={description}
        onValueChange={setDescription}
        placeholder="What it means, in more words"
      />
    </EditPanel>
  );
}
