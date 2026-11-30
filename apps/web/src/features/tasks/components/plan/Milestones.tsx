import {Link} from '@tanstack/react-router';
import {
  ConfirmDialog,
  EditPanel,
  MilestoneItem,
  OverviewSection,
  PlanWorkItem,
  SlideIn,
  SlideList,
  TextField,
} from '@tukod/ui';
import {useState} from 'react';
import {
  type BoardWorkItem,
  messageOf,
  type Milestone,
  type Task,
} from '@/lib/api';
import {useBoard, useBoardItems, useMilestones} from '../../api/board';
import {
  useAddMilestone,
  useApproveWorkItem,
  useRemoveMilestone,
  useRemoveWorkItem,
  useUnapproveWorkItem,
  useUpdateMilestone,
} from '../../api/plan';
import {
  groupByMilestone,
  type MilestoneGroup,
  milestonesMeta,
} from '../../utils/plan/milestones';
import {nextNumber} from '../../utils/plan/questions';
import {columnOf, sessionOf} from '../../utils/plan/work-items';
import {useReadOnly} from '../../hooks/read-only';
import {AddAction, InPlace, Refusal} from './parts';
import {WorkItemEditor} from './WorkItemEditor';

/** Where the task's work stops for review: its milestones, each with its work items. */
export function Milestones({task}: {task: Task}) {
  const {data: milestones} = useMilestones(task.id);
  const {data: items} = useBoardItems(task.id);
  const [adding, setAdding] = useState(false);
  return (
    <OverviewSection
      title="Milestones"
      count={milestonesMeta(milestones, items)}
      onAdd={() => setAdding(true)}
      addOnHover
    >
      <SlideList>
        {groupByMilestone(milestones, items).map(group => (
          <SlideIn key={group.milestone?.id ?? 'none'}>
            <MilestoneGroupItem task={task} group={group} />
          </SlideIn>
        ))}
        {adding ? (
          <SlideIn key="adding" className="flex flex-col gap-6">
            <MilestoneEditor
              taskId={task.id}
              number={nextNumber(milestones)}
              onDone={() => setAdding(false)}
            />
          </SlideIn>
        ) : (
          <SlideIn key="add">
            <AddAction
              always={milestones.length === 0}
              onClick={() => setAdding(true)}
            >
              Add milestone
            </AddAction>
          </SlideIn>
        )}
      </SlideList>
    </OverviewSection>
  );
}

/** A milestone with its work items under it, or the work items in none. */
function MilestoneGroupItem({
  task,
  group,
}: {
  task: Task;
  group: MilestoneGroup;
}) {
  const {milestone, approved} = group;
  const remove = useRemoveMilestone(task.id);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const items = (
    <WorkItems
      task={task}
      items={group.items}
      milestone={milestone?.number ?? null}
    />
  );
  if (milestone === null) {
    return (
      <MilestoneItem number={null} className="group/milestone">
        {items}
      </MilestoneItem>
    );
  }
  return (
    <InPlace state={editing ? 'editing' : 'reading'}>
      {editing ? (
        <div className="group/milestone flex flex-col pt-4 pb-8">
          <MilestoneEditor
            taskId={task.id}
            milestone={milestone}
            number={milestone.number}
            onDone={() => setEditing(false)}
          />
          {items}
        </div>
      ) : (
        // Motion: as items are approved, MilestoneItem ticks its approved
        // count and fills the line under its head to match (slow).
        <MilestoneItem
          number={milestone.number}
          title={milestone.title}
          description={milestone.description}
          approved={approved}
          {...(!readOnly && {
            onEdit: () => {
              setRefusal(null);
              setEditing(true);
            },
            onRemove: () =>
              remove
                .mutateAsync({taskId: task.id, number: milestone.number})
                .catch((error: unknown) => setRefusal(messageOf(error))),
          })}
          className="group/milestone"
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

/** A milestone's work items, each edited in place, and adding one to it. */
function WorkItems({
  task,
  items,
  milestone,
}: {
  task: Task;
  items: BoardWorkItem[];
  milestone: number | null;
}) {
  const [adding, setAdding] = useState(false);
  return (
    <div className="flex flex-col">
      <SlideList>
        {items.map(item => (
          <SlideIn key={item.id}>
            <WorkItemRow task={task} item={item} />
          </SlideIn>
        ))}
        {adding ? (
          <SlideIn key="adding" className="flex flex-col gap-6 py-6">
            <WorkItemEditor
              task={task}
              milestone={milestone}
              onDone={() => setAdding(false)}
            />
          </SlideIn>
        ) : (
          <SlideIn key="add">
            <AddAction
              within="milestone"
              className="py-4 pl-20"
              onClick={() => setAdding(true)}
            >
              Add work item
            </AddAction>
          </SlideIn>
        )}
      </SlideList>
    </div>
  );
}

/**
 * A work item under its milestone, opening its page: what its agent is
 * doing, its tests and its column; approving it, editing and removing it
 * show while it is hovered.
 */
function WorkItemRow({task, item}: {task: Task; item: BoardWorkItem}) {
  const {data: board} = useBoard(task.id);
  const approve = useApproveWorkItem(task);
  const unapprove = useUnapproveWorkItem(task);
  const remove = useRemoveWorkItem(task);
  const readOnly = useReadOnly();
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const name = `W${item.number}`;
  const column = columnOf(item, board);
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
        // Motion: the working dot breathes while its agent works, and its
        // column's mark cross-fades when it moves.
        <PlanWorkItem
          number={item.number}
          title={item.title}
          // A cancelled task's agents are stopped: nothing is working or waiting.
          {...(!readOnly && {session: sessionOf(item)})}
          tests={item.tests.total > 0 ? item.tests : undefined}
          column={{
            name: column?.name ?? '',
            color: column?.color ?? 'gray',
          }}
          done={column?.category === 'done'}
          approved={item.approvedAt !== null}
          {...(!readOnly && {
            onApprovedChange: (on: boolean) =>
              (on ? approve : unapprove)
                .mutateAsync(which)
                .then(() => setRefusal(null), refused),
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
        “{item.title}” goes from the plan and the board, with its test cases and
        its agents’ sessions. This can’t be undone.
      </ConfirmDialog>
    </InPlace>
  );
}
