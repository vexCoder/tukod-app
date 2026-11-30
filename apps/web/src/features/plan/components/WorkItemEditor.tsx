import {Checkbox, EditPanel, Select, TextField} from '@tukod/ui';
import {useState} from 'react';
import {type BoardWorkItem, messageOf, type Task} from '@/lib/api';
import {
  useAddWorkItem,
  useBoard,
  useBoardItems,
  useGoals,
  useMilestones,
  useUpdateWorkItem,
} from '../api/plan';
import {nextNumber} from '../utils/questions';
import {Refusal} from './parts';

const NONE = 'none';

export interface WorkItemEditorProps {
  task: Task;
  /** The work item to edit. Without one, it adds a new one. */
  item?: BoardWorkItem;
  /** The milestone a new one goes in, by number. `null` for none. */
  milestone?: number | null;
  onDone: () => void;
}

/**
 * A work item opened in place, to edit or add: its title and description,
 * the milestone it is in and the goals it serves.
 */
export function WorkItemEditor({
  task,
  item,
  milestone: into = null,
  onDone,
}: WorkItemEditorProps) {
  const {data: milestones} = useMilestones(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: board} = useBoard(task.id);
  const {data: items} = useBoardItems(task.id);
  const add = useAddWorkItem(task);
  const update = useUpdateWorkItem(task.id);
  const [title, setTitle] = useState(item?.title ?? '');
  const [description, setDescription] = useState(item?.description ?? '');
  const [milestone, setMilestone] = useState<number | null>(
    item
      ? (milestones.find(m => m.id === item.milestoneId)?.number ?? null)
      : into,
  );
  const [served, setServed] = useState<number[]>(
    item
      ? goals.filter(g => item.goalIds.includes(g.id)).map(g => g.number)
      : [],
  );
  const [refusal, setRefusal] = useState<string | null>(null);
  const number = item?.number ?? nextNumber(items);
  const first =
    board?.columns.find(c => c.category === 'unstarted') ?? board?.columns[0];
  const links = {milestone, goals: served};
  const save = () =>
    (item
      ? update.mutateAsync({
          taskId: task.id,
          number,
          title,
          description,
          ...links,
        })
      : add.mutateAsync({taskId: task.id, title, description, ...links})
    ).then(onDone, (error: unknown) => setRefusal(messageOf(error)));
  const byNumber = <T extends {number: number}>(list: readonly T[]) =>
    [...list].sort((a, b) => a.number - b.number);
  return (
    <>
      <EditPanel
        label={item ? `Edit W${number}` : `Add W${number}`}
        hint={
          item
            ? 'Its agent reads the change on its next turn'
            : first && `It starts in ${first.name}`
        }
        confirmLabel={item ? 'Save' : 'Add'}
        confirmDisabled={title.trim() === ''}
        onConfirm={save}
        onCancel={onDone}
      >
        <TextField
          label="Title"
          value={title}
          onValueChange={setTitle}
          placeholder="One step of the work"
          autoFocus
        />
        <TextField
          label="Description"
          value={description}
          onValueChange={setDescription}
          placeholder="What it does, for the agent that does it"
          multiline
        />
        <Select
          label="Milestone"
          options={[
            {value: NONE, label: 'No milestone'},
            ...byNumber(milestones).map(m => ({
              value: String(m.number),
              label: `M${m.number} ${m.title}`,
            })),
          ]}
          value={milestone === null ? NONE : String(milestone)}
          onValueChange={value =>
            setMilestone(value === NONE ? null : Number(value))
          }
        />
        {goals.length > 0 && (
          <div
            role="group"
            aria-label="Goals it serves"
            className="flex flex-col gap-6"
          >
            <span aria-hidden className="text-caption text-faint">
              Goals it serves
            </span>
            {byNumber(goals).map(goal => (
              <Checkbox
                key={goal.id}
                checked={served.includes(goal.number)}
                onCheckedChange={on =>
                  setServed(
                    on
                      ? [...served, goal.number].sort((a, b) => a - b)
                      : served.filter(n => n !== goal.number),
                  )
                }
              >
                {`G${goal.number} ${goal.text}`}
              </Checkbox>
            ))}
          </div>
        )}
      </EditPanel>
      {refusal && <Refusal>{refusal}</Refusal>}
    </>
  );
}
