import {
  Icon,
  type PlanItemStatus,
  Properties,
  Property,
  Tag,
  TagPicker,
} from '@tukod/ui';
import {
  Circle,
  CircleCheck,
  CircleDot,
  type LucideIcon,
  Milestone as MilestoneIcon,
  Target,
} from 'lucide-react';
import {useState} from 'react';
import {messageOf, type Task, type WorkItem} from '@/lib/api';
import {
  useGoals,
  useMilestones,
  usePatchItems,
  useTags,
  useUpdateWorkItem,
} from '../../api/plan';
import {useReadOnly} from '../../hooks/read-only';

const STATUS: Record<
  PlanItemStatus,
  {icon: LucideIcon; tone: string; text: string}
> = {
  todo: {icon: Circle, tone: 'text-faint', text: 'To do'},
  active: {icon: CircleDot, tone: 'text-needs-you', text: 'Being done now'},
  done: {icon: CircleCheck, tone: 'text-passed', text: 'Done'},
};

export interface WorkItemPropertiesProps {
  task: Task;
  item: WorkItem;
}

/**
 * Beside its page: whether it is done, its milestone, goals and tags.
 */
export function WorkItemProperties({task, item}: WorkItemPropertiesProps) {
  const {data: milestones} = useMilestones(task.id);
  const {data: goals} = useGoals(task.id);
  const {data: tags} = useTags(task.projectId);
  const update = useUpdateWorkItem(task);
  const patch = usePatchItems(task.id);
  const readOnly = useReadOnly();
  const [error, setError] = useState<string | null>(null);

  const status = STATUS[item.status];
  const milestone = milestones.find(m => m.id === item.milestoneId);
  const itsGoals = goals.filter(g => item.goalIds.includes(g.id));

  return (
    <Properties>
      <Property label="Status">
        <p className="flex items-center gap-8 text-body text-fg">
          <Icon icon={status.icon} className={status.tone} />
          {status.text}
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
      <Property label="Tags">
        {readOnly ? (
          <ItsTags
            names={item.tagIds.flatMap(
              id => tags.find(tag => tag.id === id)?.name ?? [],
            )}
          />
        ) : (
          <TagPicker
            tags={tags.map(tag => ({id: tag.id, label: tag.name}))}
            value={item.tagIds}
            onValueChange={tagIds => {
              // The tags show as picked at once, and as they were if refused.
              const before = item.tagIds;
              const setTags = (ids: string[]) =>
                patch(items =>
                  items.map(i => (i.id === item.id ? {...i, tagIds: ids} : i)),
                );
              setTags(tagIds);
              update
                .mutateAsync({taskId: task.id, number: item.number, tagIds})
                .catch(e => {
                  setTags(before);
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

/** A work item's tags, only shown, as on a cancelled task. */
function ItsTags({names}: {names: readonly string[]}) {
  if (names.length === 0)
    return <p className="text-small text-faint">No tags</p>;
  return (
    <div className="flex flex-wrap gap-6">
      {names.map(name => (
        <Tag key={name} name={name} />
      ))}
    </div>
  );
}
