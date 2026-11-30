// What the work item page's parts are tested over: tukod's TUK-1, Google
// auth, on the default board, with its work items as the screen tests give
// them, and each part fed the work item the board's cache keeps, as the
// page feeds it.
import type {ReactNode} from 'react';
import {useTask} from '../api/tasks';
import type {BoardWorkItem, Task, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {useBoard, useBoardItems, useWatchBoard} from '../api/board';

export interface Seeded {
  projectId: string;
  taskId: string;
  column: Record<'todo' | 'doing' | 'review' | 'done', string>;
  transition: Record<'start' | 'finish' | 'approve' | 'changes', string>;
}

/** TUK-1, Google auth, with no work items yet. */
export async function seedTask(b: FakeBackend): Promise<Seeded> {
  const {projectId} = withProject(b, 'tukod');
  const task = await b.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  const board = (await b.api.tasks.board.getBoard({taskId: task.id}))!;
  const id = (name: string) => board.columns.find(c => c.name === name)!.id;
  const way = (name: string) =>
    board.transitions.find(t => t.name === name)!.id;
  return {
    projectId,
    taskId: task.id,
    column: {
      todo: id('Todo'),
      doing: id('In progress'),
      review: id('Review'),
      done: id('Done'),
    },
    transition: {
      start: way('Start'),
      finish: way('Finish'),
      approve: way('Approve'),
      changes: way('Changes requested'),
    },
  };
}

/** A work item of the task, in `column` if one is given. */
export async function addItem(
  b: FakeBackend,
  seeded: Seeded,
  title: string,
  more: {
    description?: string;
    column?: keyof Seeded['column'];
    tagIds?: string[];
    milestone?: number;
    goals?: number[];
  } = {},
) {
  const item = await b.api.tasks.workItems.addWorkItem({
    taskId: seeded.taskId,
    title,
    description: more.description ?? '',
    ...(more.milestone !== undefined && {milestone: more.milestone}),
    goals: more.goals ?? [],
    tagIds: more.tagIds ?? [],
  });
  if (more.column) {
    b.changeWorkItem(seeded.taskId, item.number, {
      columnId: seeded.column[more.column],
    });
  }
  return item;
}

/**
 * A part of the page for work item `number`, given the task, its board and
 * the work item as the board's cache has it now.
 */
export function WithItem({
  taskId,
  number,
  children,
}: {
  taskId: string;
  number: number;
  children: (given: {
    task: Task;
    board: Workflow;
    item: BoardWorkItem;
  }) => ReactNode;
}) {
  const {data: task} = useTask(taskId);
  const {data: board} = useBoard(taskId);
  return (
    <Items task={task!} board={board!} number={number} render={children} />
  );
}

function Items({
  task,
  board,
  number,
  render,
}: {
  task: Task;
  board: Workflow;
  number: number;
  render: (given: {
    task: Task;
    board: Workflow;
    item: BoardWorkItem;
  }) => ReactNode;
}) {
  useWatchBoard(task);
  const {data: items} = useBoardItems(task.id);
  const item = items.find(i => i.number === number);
  return item ? render({task, board, item}) : <p>No W{number}</p>;
}

/** What was asked of `path`, in order. */
export const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
