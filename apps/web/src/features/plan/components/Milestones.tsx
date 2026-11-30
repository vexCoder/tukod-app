import {Link} from '@tanstack/react-router';
import {
  ConfirmDialog,
  EditPanel,
  Icon,
  IconButton,
  MilestoneItem,
  PlanWorkItem,
  TextField,
} from '@tukod/ui';
import {
  BadgeCheck,
  BadgeX,
  Milestone as MilestoneIcon,
  Pencil,
  X,
} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {SlideIn, SlideList} from '@/components/motion/SlideIn';
import {
  type BoardWorkItem,
  messageOf,
  type Milestone,
  type Task,
} from '@/lib/api';
import {
  useAddMilestone,
  useApproveWorkItem,
  useBoard,
  useBoardItems,
  useMilestones,
  useRemoveMilestone,
  useRemoveWorkItem,
  useUnapproveWorkItem,
  useUpdateMilestone,
} from '../api/plan';
import {
  groupByMilestone,
  type MilestoneGroup,
  milestonesMeta,
} from '../utils/milestones';
import {nextNumber} from '../utils/questions';
import {columnOf, sessionOf} from '../utils/work-items';
import {AddAction, InPlace, PlanSection, Refusal} from './parts';
import {WorkItemEditor} from './WorkItemEditor';

/** Where the task's work stops for review: its milestones, each with its work items. */
export function Milestones({task}: {task: Task}) {
  const {data: milestones} = useMilestones(task.id);
  const {data: items} = useBoardItems(task.id);
  const [adding, setAdding] = useState(false);
  return (
    <PlanSection
      title="Milestones"
      meta={milestonesMeta(milestones, items)}
      onAdd={() => setAdding(true)}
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
    </PlanSection>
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
      <section
        aria-label="No milestone"
        className="group/milestone flex flex-col pt-4 pb-8"
      >
        <h3 className="flex items-center gap-8 py-4 text-body font-semibold text-muted">
          <Icon icon={MilestoneIcon} className="text-muted" />
          No milestone
        </h3>
        {items}
      </section>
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
        // Motion: the approved count ticks as items are approved, and a
        // line under the head fills to match (slow) — MilestoneItem's to do.
        <MilestoneItem
          number={milestone.number}
          title={milestone.title}
          description={milestone.description}
          approved={approved}
          onEdit={() => {
            setRefusal(null);
            setEditing(true);
          }}
          onRemove={() =>
            remove
              .mutateAsync({taskId: task.id, number: milestone.number})
              .catch((error: unknown) => setRefusal(messageOf(error)))
          }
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
    <>
      <EditPanel
        label={milestone ? `Edit M${number}` : `Add M${number}`}
        hint="Description is optional"
        confirmLabel={milestone ? 'Save' : 'Add'}
        confirmDisabled={title.trim() === ''}
        onConfirm={save}
        onCancel={onDone}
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
      {refusal && <Refusal>{refusal}</Refusal>}
    </>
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
 * A work item under its milestone, opening its page; approving it, editing
 * and removing it show while it is hovered.
 */
function WorkItemRow({task, item}: {task: Task; item: BoardWorkItem}) {
  const {data: board} = useBoard(task.id);
  const approve = useApproveWorkItem(task);
  const unapprove = useUnapproveWorkItem(task);
  const remove = useRemoveWorkItem(task);
  const [editing, setEditing] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [refusal, setRefusal] = useState<string | null>(null);
  const name = `W${item.number}`;
  const approved = item.approvedAt !== null;
  const refused = (error: unknown) => setRefusal(messageOf(error));
  const act = (run: Promise<unknown>) =>
    run.then(() => setRefusal(null), refused);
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
        <div className="group flex items-center gap-10">
          <div className="min-w-0 flex-1">
            {/* Motion: the working dot breathes while its agent works, and its column mark cross-fades when it moves. */}
            <PlanWorkItem
              number={item.number}
              title={item.title}
              session={sessionOf(item)}
              column={columnOf(item, board)?.name ?? ''}
              approved={approved}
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
          </div>
          <RowActions>
            {approved ? (
              <IconButton
                icon={BadgeX}
                size={14}
                label={`Unapprove ${name}`}
                onClick={() =>
                  act(
                    unapprove.mutateAsync({
                      taskId: task.id,
                      number: item.number,
                    }),
                  )
                }
              />
            ) : (
              <IconButton
                icon={BadgeCheck}
                size={14}
                label={`Approve ${name}`}
                onClick={() =>
                  act(
                    approve.mutateAsync({taskId: task.id, number: item.number}),
                  )
                }
              />
            )}
            <IconButton
              icon={Pencil}
              label={`Edit ${name}`}
              onClick={() => {
                setRefusal(null);
                setEditing(true);
              }}
            />
            <IconButton
              icon={X}
              size={14}
              label={`Remove ${name}`}
              onClick={() => setRemoving(true)}
            />
          </RowActions>
        </div>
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
            .mutateAsync({taskId: task.id, number: item.number})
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

/** A row's own actions, shown while it is hovered or focused. */
function RowActions({children}: {children: ReactNode}) {
  return (
    <span className="flex shrink-0 items-center gap-6 opacity-0 transition-opacity duration-120 group-focus-within:opacity-100 group-hover:opacity-100">
      {children}
    </span>
  );
}
