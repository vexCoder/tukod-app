import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {PlanScreen} from './PlanScreen';

interface At {
  projectId: string;
  taskId: string;
}

/** The plan of TUK-1, once `seed` has planned what it likes, or of the task `seed` names. */
async function openPlan(
  seed?: (backend: FakeBackend, at: At) => Promise<string | void>,
) {
  let at: At = {projectId: '', taskId: ''};
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend, 'tukod');
    const {id} = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    at = {projectId, taskId: id};
    const other = await seed?.(backend, at);
    if (other) at = {projectId, taskId: other};
    return {
      ui: <PlanScreen projectId={projectId} taskId={at.taskId} />,
      route: '/projects/$projectId/tasks/$taskId/plan',
      path: `/projects/${projectId}/tasks/${at.taskId}/plan`,
    };
  });
  return {...mounted, ...at};
}

/** Two work items in Todo, and one in Done. */
async function threeItems(backend: FakeBackend, {taskId}: At) {
  const {workItems} = backend.api.tasks;
  await workItems.addWorkItem({taskId, title: 'Users table'});
  await workItems.addWorkItem({taskId, title: 'OAuth client'});
  await workItems.addWorkItem({taskId, title: 'Spike'});
  const board = await backend.api.tasks.board.getBoard({taskId});
  backend.changeWorkItem(taskId, 3, {
    columnId: board!.columns.find(c => c.name === 'Done')!.id,
  });
}

/** The task's way out of Todo, as its board has it. */
function wayOutOfTodo(backend: FakeBackend, taskId: string) {
  const board = backend.workflows.find(w => w.taskId === taskId)!;
  const todo = backend.columns.find(
    c => c.workflowId === board.id && c.name === 'Todo',
  )!;
  return backend.transitions.find(
    t => t.fromColumnId === todo.id && t.trigger === 'manual',
  )!;
}

const start = () =>
  page
    .getByRole('banner', {name: 'Window bar'})
    .getByRole('button', {name: 'Start'});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
const rowText = (title: string) => () =>
  page.getByRole('link', {name: title}).element().parentElement!.textContent;

describe('PlanScreen', () => {
  it('says the task is gone when there is no such task', async () => {
    await openPlan(async () => 'task-gone');

    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText('It was removed, or its link is from somewhere else.'),
      )
      .toBeVisible();
    expect(start().elements()).toEqual([]);
  });

  it('shows the task, then its questions, goals and milestones', async () => {
    await openPlan();

    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Google auth'}))
      .toBeVisible();
    expect(
      page
        .getByRole('region')
        .elements()
        .map(region => region.getAttribute('aria-label')),
    ).toEqual(['Questions', 'Goals', 'Milestones']);
  });

  it('can’t start when no work item is waiting to', async () => {
    await openPlan();

    await expect.element(start()).toBeDisabled();
  });

  it('starts the work items still to start, by number, from the window bar', async () => {
    const {backend, taskId} = await openPlan(threeItems);

    await start().click();

    await expect
      .poll(() => callsTo(backend, 'tasks.board.startWorkItems'))
      .toEqual([{taskId, numbers: [1, 2]}]);
    await expect.poll(rowText('Users table')).toBe('W1Users tableIn progress');
    await expect.element(start()).toBeDisabled();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });

  it('says why work items didn’t start, on the plan', async () => {
    const {backend} = await openPlan(async (b, at) => {
      await threeItems(b, at);
      wayOutOfTodo(b, at.taskId).formLabel = 'Why now';
    });
    const way = wayOutOfTodo(backend, backend.tasks[0]!.id).name;

    await start().click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        `"${way}" needs "Why now" filled in. "${way}" needs "Why now" filled in.`,
      );
  });

  it('says why a start is refused, and clears it once a start goes through', async () => {
    const {backend, taskId} = await openPlan(threeItems);
    const task = backend.tasks.splice(0, 1)[0]!;

    await start().click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);

    backend.tasks.push(task);
    await start().click();

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    await expect
      .poll(rowText('OAuth client'))
      .toBe('W2OAuth clientIn progress');
  });

  it('keeps its work items current as the board tells of changes', async () => {
    const {backend, taskId} = await openPlan(threeItems);
    await expect.poll(rowText('Users table')).toBe('W1Users tableTodo');

    const board = await backend.api.tasks.board.getBoard({taskId});
    backend.changeWorkItem(taskId, 1, {
      columnId: board!.columns.find(c => c.name === 'Review')!.id,
    });

    await expect.poll(rowText('Users table')).toBe('W1Users tableReview');
    expect(callsTo(backend, 'tasks.board.watchBoard')).toEqual([{taskId}]);
  });
});
