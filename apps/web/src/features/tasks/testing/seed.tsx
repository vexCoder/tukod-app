// What the ticket page's parts are tested over: tukod's TUK-1, Google auth,
// on the default board (To do, In progress, Review, Done, and Build), with
// its work items as the screen tests give them, and each part fed the task
// and its board as the caches keep them, as the page feeds it.
import type {ReactNode} from 'react';
import type {BoardTask, Task, WorkItem, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {useBoard, useBoardTasks, useWatchBoard} from '../api/board';
import {useWorkItems} from '../api/plan';
import {useTask} from '../api/tasks';

export interface Seeded {
  projectId: string;
  taskId: string;
  column: Record<'todo' | 'doing' | 'review' | 'done', string>;
  /** Build, the default workflow's one named agent. */
  buildId: string;
}

/** TUK-1, Google auth, in To do, with no work items yet. */
export async function seedTask(b: FakeBackend): Promise<Seeded> {
  const {projectId} = withProject(b, 'tukod');
  const task = await b.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  const board = (await b.api.tasks.board.getBoard({projectId}))!;
  const id = (name: string) => board.columns.find(c => c.name === name)!.id;
  return {
    projectId,
    taskId: task.id,
    column: {
      todo: id('To do'),
      doing: id('In progress'),
      review: id('Review'),
      done: id('Done'),
    },
    buildId: board.agents.find(a => a.name === 'Build')!.id,
  };
}

/** A work item of the task, in the state given, to do without one. */
export async function addItem(
  b: FakeBackend,
  seeded: Pick<Seeded, 'taskId'>,
  title: string,
  more: {
    description?: string;
    status?: WorkItem['status'];
    labelIds?: string[];
    milestone?: number;
    goals?: number[];
  } = {},
): Promise<WorkItem> {
  const item = await b.api.tasks.workItems.addWorkItem({
    taskId: seeded.taskId,
    title,
    description: more.description ?? '',
    ...(more.milestone !== undefined && {milestone: more.milestone}),
    goals: more.goals ?? [],
    labelIds: more.labelIds ?? [],
  });
  if (more.status) {
    b.changeWorkItem(seeded.taskId, item.number, {status: more.status});
  }
  return item;
}

/** What a part of the page is given: the task, its board and its card as the caches have them now. */
export interface GivenTask {
  task: Task;
  board: Workflow;
  card: BoardTask;
}

/** A part of the ticket's page, given the task as the caches have it now. */
export function WithTask({
  taskId,
  children,
}: {
  taskId: string;
  children: (given: GivenTask) => ReactNode;
}) {
  const {data: task} = useTask(taskId);
  return <OnBoard task={task!} render={children} />;
}

function OnBoard({
  task,
  render,
}: {
  task: Task;
  render: (given: GivenTask) => ReactNode;
}) {
  useWatchBoard(task.projectId);
  const {data: board} = useBoard(task.projectId);
  const {data: tasks} = useBoardTasks(task.projectId);
  const card = tasks.find(t => t.id === task.id);
  return card ? render({task, board: board!, card}) : <p>No {task.key}</p>;
}

/** A part of the page for work item `number`, given it as the cache has it now. */
export function WithItem({
  taskId,
  number,
  children,
}: {
  taskId: string;
  number: number;
  children: (given: GivenTask & {item: WorkItem}) => ReactNode;
}) {
  return (
    <WithTask taskId={taskId}>
      {given => <Item given={given} number={number} render={children} />}
    </WithTask>
  );
}

function Item({
  given,
  number,
  render,
}: {
  given: GivenTask;
  number: number;
  render: (given: GivenTask & {item: WorkItem}) => ReactNode;
}) {
  const {data: items} = useWorkItems(given.task.id);
  const item = items.find(i => i.number === number);
  return item ? render({...given, item}) : <p>No W{number}</p>;
}

/** What was asked of `path`, in order. */
export const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
