import {
  Icon,
  type PlanItemStatus,
  Properties,
  Property,
  LabelChip,
  LabelPicker,
  WorkItemMark,
} from '@tukod/ui';
import {Milestone as MilestoneIcon, Target} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Task, type WorkItem} from '@/lib/api';
import {
  useGoals,
  useMilestones,
  usePatchItems,
  useLabels,
  useUpdateWorkItem,
} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';

const STATUS: Record<PlanItemStatus, string> = {
  todo: 'To do',
  active: 'Being done now',
  done: 'Done',
};

export interface WorkItemPropertiesProps {
  task: Task;
  item: WorkItem;
}

/**
 * Beside its page: whether it is done, its milestone, goals and labels.
 */
export function WorkItemProperties({task, item}: WorkItemPropertiesProps) {
  const {data: milestones} = useMilestones(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: labels} = useLabels(task.projectId);
  const update = useUpdateWorkItem(task);
  const patch = usePatchItems(task.id);
  const readOnly = useReadOnly();
  const [error, setError] = useState<string | null>(null);

  const milestone = milestones.find(m => m.id === item.milestoneId);
  const itsGoals = goals.filter(g => item.goalIds.includes(g.id));

  return (
    <Properties>
      <Property label="Status">
        <p className="flex items-center gap-8 text-body text-fg">
          <WorkItemMark status={item.status} />
          {STATUS[item.status]}
        </p>
        {item.request !== null && (
          <p className="pl-32 text-small text-faint">Changes asked for</p>
        )}
      </Property>
      <Property label="Milestone">
        {milestone ? (
          <>
            <p className="flex items-center gap-8 text-body text-fg-soft">
              <Icon icon={MilestoneIcon} className="text-muted" />
              <span className="font-mono text-small text-faint">
                M{milestone.number}
              </span>
              {milestone.title}
            </p>
            {milestone.description && (
              <p className="pl-32 text-small text-faint">
                {milestone.description}
              </p>
            )}
          </>
        ) : (
          <p className="text-small text-faint">In no milestone</p>
        )}
      </Property>
      <Property label="Goals">
        {itsGoals.length === 0 ? (
          <p className="text-small text-faint">It serves no goal yet</p>
        ) : (
          <ul className="flex flex-col gap-8">
            {itsGoals.map(goal => (
              <li key={goal.id} className="flex flex-col gap-4">
                <p className="flex items-center gap-8 text-body text-fg-soft">
                  <Icon icon={Target} className="text-muted" />
                  <span className="font-mono text-small text-faint">
                    G{goal.number}
                  </span>
                  {goal.text}
                </p>
                {goal.description && (
                  <p className="pl-32 text-small text-faint">
                    {goal.description}
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Property>
      <Property label="Labels">
        {readOnly ? (
          <ItsLabels
            names={item.labelIds.flatMap(
              id => labels.find(label => label.id === id)?.name ?? [],
            )}
          />
        ) : (
          <LabelPicker
            labels={labels.map(label => ({id: label.id, label: label.name}))}
            value={item.labelIds}
            onValueChange={labelIds => {
              // The labels show as picked at once, and as they were if refused.
              const before = item.labelIds;
              const setLabels = (ids: string[]) =>
                patch(items =>
                  items.map(i =>
                    i.id === item.id ? {...i, labelIds: ids} : i,
                  ),
                );
              setLabels(labelIds);
              update
                .mutateAsync({taskId: task.id, number: item.number, labelIds})
                .catch(e => {
                  setLabels(before);
                  setError(messageOf(e));
                });
            }}
          />
        )}
      </Property>
      {error && (
        <p role="alert" className="text-small text-failed">
          {error}
        </p>
      )}
    </Properties>
  );
}

/** A work item's labels, only shown, as on a cancelled task. */
function ItsLabels({names}: {names: readonly string[]}) {
  if (names.length === 0)
    return <p className="text-small text-faint">No labels</p>;
  return (
    <div className="flex flex-wrap gap-6">
      {names.map(name => (
        <LabelChip key={name} name={name} />
      ))}
    </div>
  );
}
