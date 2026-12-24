import {Link} from '@tanstack/react-router';
import {
  ConfirmDialog,
  EditPanel,
  MilestoneItem,
  PlanWorkItem,
  SlideIn,
  SlideList,
  TextField,
} from '@tukod/ui';
import {useState} from 'react';
import {messageOf, type Milestone, type Task, type WorkItem} from '@/lib/api';
import {
  useAddMilestone,
  useMilestones,
  useRemoveMilestone,
  useRemoveWorkItem,
  useTestCount,
  useUpdateMilestone,
  useWorkItems,
} from '../../api/plan';
import {
  groupByMilestone,
  type MilestoneGroup,
} from '../../utils/task/milestones';
import {nextNumber} from '../../utils/task/questions';
import {useReadOnly} from '../../hooks/read-only';
import {
  AddAction,
  AddActions,
  InPlace,
  NothingYet,
  PlanSection,
  Refusal,
} from './parts';
import {WorkItemEditor} from './WorkItemEditor';

/**
 * The task's work items, as a checklist under its milestones. They are done
 * one at a time, in order.
 */
export function Milestones({
  task,
  waits = false,
}: {
  task: Task;
  /** The task waits on the person: the work item being done says so. */
  waits?: boolean;
}) {
  const {data: milestones} = useMilestones(task.id);
  const {data: items} = useWorkItems(task.id);
  const readOnly = useReadOnly();
  const [adding, setAdding] = useState<'milestone' | 'item' | null>(null);
  const groups = groupByMilestone(milestones, items);
  const nothing = groups.length === 0;
  return (
    <PlanSection title="Work items">
      {nothing && readOnly && <NothingYet>No work items.</NothingYet>}
      <SlideList>
        {groups.map(group => (
          <SlideIn key={group.milestone?.id ?? 'none'}>
            <div data-part={group.milestone && `M${group.milestone.number}`}>
              <MilestoneGroupItem task={task} group={group} waits={waits} />
            </div>
          </SlideIn>
        ))}
        {adding === 'item' && (
          <SlideIn key="adding-item" className="flex flex-col gap-6 py-6">
            <WorkItemEditor
              task={task}
              milestone={null}
              onDone={() => setAdding(null)}
            />
          </SlideIn>
        )}
        {adding === 'milestone' && (
          <SlideIn key="adding" className="flex flex-col gap-6">
            <MilestoneEditor
              taskId={task.id}
              number={nextNumber(milestones)}
              onDone={() => setAdding(null)}
            />
          </SlideIn>
        )}
        {adding === null && (
          <SlideIn key="add">
            <AddActions always={nothing}>
              <AddAction onClick={() => setAdding('item')}>
                Add work item
              </AddAction>
              <AddAction onClick={() => setAdding('milestone')}>
                Add milestone
              </AddAction>
            </AddActions>
          </SlideIn>
        )}
      </SlideList>
    </PlanSection>
  );
}

/** A milestone with its work items under it, or the work items in none. */
function MilestoneGroupItem({
  task,
  group,
  waits,
}: {
  task: Task;
  group: MilestoneGroup;
  waits: boolean;
}) {
  const {milestone} = group;
  const remove = useRemoveMilestone(task.id);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const items = (
    <SlideList>
      {group.items.map(item => (
        <SlideIn key={item.id}>
          <WorkItemRow task={task} item={item} waits={waits} />
        </SlideIn>
      ))}
      {adding && milestone !== null && (
        <SlideIn key="adding" className="flex flex-col gap-6 py-6">
          <WorkItemEditor
            task={task}
            milestone={milestone.number}
            onDone={() => setAdding(false)}
          />
        </SlideIn>
      )}
    </SlideList>
  );
  if (milestone === null) {
    return <MilestoneItem number={null}>{items}</MilestoneItem>;
  }
  return (
    <InPlace state={editing ? 'editing' : 'reading'}>
      {editing ? (
        <div className="flex flex-col pb-6">
          <MilestoneEditor
            taskId={task.id}
            milestone={milestone}
            number={milestone.number}
            onDone={() => setEditing(false)}
          />
          {items}
        </div>
      ) : (
        <MilestoneItem
          number={milestone.number}
          title={milestone.title}
          description={milestone.description}
          {...(!readOnly && {
            onAdd: () => setAdding(true),
            onEdit: () => {
              setRefusal(null);
              setEditing(true);
            },
            onRemove: () =>
              remove
                .mutateAsync({taskId: task.id, number: milestone.number})
                .catch((error: unknown) => setRefusal(messageOf(error))),
          })}
        >
          {refusal && <Refusal>{refusal}</Refusal>}
          {items}
        </MilestoneItem>
      )}
    </InPlace>
  );
}

/** A milestone opened to edit, or a new one: its title, and what it covers in more words. */
function MilestoneEditor({
  taskId,
  milestone,
  number,
  onDone,
}: {
  taskId: string;
  milestone?: Milestone;
  number: number;
  onDone: () => void;
}) {
  const add = useAddMilestone(taskId);
  const update = useUpdateMilestone(taskId);
  const [title, setTitle] = useState(milestone?.title ?? '');
  const [description, setDescription] = useState(milestone?.description ?? '');
  const [refusal, setRefusal] = useState<string | null>(null);
  const save = () =>
    (milestone
      ? update.mutateAsync({taskId, number, title, description})
      : add.mutateAsync({taskId, title, description})
    ).then(onDone, (error: unknown) => setRefusal(messageOf(error)));
  return (
    <EditPanel
      label={milestone ? `Edit M${number}` : `Add M${number}`}
      hint="Description is optional"
      confirmLabel={milestone ? 'Save' : 'Add'}
      confirmDisabled={title.trim() === ''}
      onConfirm={save}
      onCancel={onDone}
      error={refusal}
      className="gap-10 px-12 py-10"
    >
      <TextField
        label="Title"
        value={title}
        onValueChange={setTitle}
        placeholder="Where the work stops for review"
        autoFocus
      />
      <TextField
        label="Description"
        value={description}
        onValueChange={setDescription}
        placeholder="What it covers, in more words"
      />
    </EditPanel>
  );
}

/**
 * A work item under its milestone, opening its page: whether it is done,
 * what waits on the person, and its tests; editing and removing it show
 * while it is hovered.
 */
function WorkItemRow({
  task,
  item,
  waits,
}: {
  task: Task;
  item: WorkItem;
  waits: boolean;
}) {
  const tests = useTestCount(task.id, item.number);
  const remove = useRemoveWorkItem(task);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const name = `W${item.number}`;
  const refused = (error: unknown) => setRefusal(messageOf(error));
  const which = {taskId: task.id, number: item.number};
  return (
    <InPlace state={editing ? 'editing' : 'reading'}>
      {editing ? (
        <div className="py-6">
          <WorkItemEditor
            task={task}
            item={item}
            onDone={() => setEditing(false)}
          />
        </div>
      ) : (
        <PlanWorkItem
          number={item.number}
          title={item.title}
          status={item.status}
          waiting={waits && item.status === 'active' && !readOnly}
          changes={item.request !== null && item.status === 'todo'}
          tests={tests}
          {...(!readOnly && {
            onEdit: () => {
              setRefusal(null);
              setEditing(true);
            },
            onRemove: () => setRemoving(true),
          })}
          render={
            <Link
              to="/projects/$projectId/tasks/$taskId/items/$number"
              params={{
                projectId: task.projectId,
                taskId: task.id,
                number: item.number,
              }}
            />
          }
        />
      )}
      {refusal && <Refusal>{refusal}</Refusal>}
      <ConfirmDialog
        open={removing}
        onOpenChange={setRemoving}
        title={`Remove ${name}?`}
        cancelLabel="Keep it"
        confirmLabel="Remove work item"
        onConfirm={() =>
          remove
            .mutateAsync(which)
            .catch(refused)
            .finally(() => setRemoving(false))
        }
      >
        “{item.title}” goes from the task, with its test cases. What it changed
        in the task’s folder stays. This can’t be undone.
      </ConfirmDialog>
    </InPlace>
  );
}
