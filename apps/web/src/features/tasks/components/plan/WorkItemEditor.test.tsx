import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {createApi, type Task} from '@/lib/api';
import {createTrpc} from '@/lib/trpc';
import type {FakeBackend} from '@/testing/fake-backend';
import {fakeLink} from '@/testing/fake-link';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {WorkItemEditor, type WorkItemEditorProps} from './WorkItemEditor';

interface Seeded {
  task: Task;
  backend: FakeBackend;
}

/**
 * The editor over TUK-1, which has two goals and two milestones and
 * whatever else `seed` adds; editing work item `edit` if given.
 */
async function openEditor(
  props: {edit?: number; milestone?: number | null} = {},
  seed?: (at: Seeded) => Promise<unknown>,
  {goals = true}: {goals?: boolean} = {},
) {
  const onDone = vi.fn<() => void>();
  let task = {} as Task;
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend, 'tukod');
    const tasks = backend.api.tasks;
    const {id: taskId} = await tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    });
    if (goals) {
      await tasks.goals.addGoal({taskId, text: 'People sign in with Google'});
      await tasks.goals.addGoal({taskId, text: 'Sessions survive a restart'});
    }
    await tasks.milestones.addMilestone({taskId, title: 'Sign-in works'});
    await tasks.milestones.addMilestone({taskId, title: 'Tokens are kept'});
    task = (await tasks.getTask({id: taskId}))!;
    await seed?.({task, backend});
    const items = await tasks.board.listWorkItems({taskId});
    const item = items.find(i => i.number === props.edit);
    const given: Partial<WorkItemEditorProps> = {};
    if (props.milestone !== undefined) given.milestone = props.milestone;
    return (
      <WorkItemEditor task={task} item={item} onDone={onDone} {...given} />
    );
  });
  return {...mounted, onDone, task};
}

const form = (name: string) => page.getByRole('form', {name});
const milestone = () => page.getByRole('combobox', {name: 'Milestone'});
const goal = (name: string) => page.getByRole('checkbox', {name});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

describe('WorkItemEditor, adding', () => {
  it('adds the next work item, saying where it starts, its title focused', async () => {
    await openEditor({}, async ({task, backend}) => {
      for (const title of ['One', 'Two', 'Three']) {
        await backend.api.tasks.workItems.addWorkItem({taskId: task.id, title});
      }
      await backend.api.tasks.workItems.removeWorkItem({
        taskId: task.id,
        number: 2,
      });
    });

    const add = form('Add W4');
    await expect.element(add.getByText('It starts in To do')).toBeVisible();
    await expect.element(add.getByLabelText('Title')).toHaveFocus();
    await expect.element(add.getByRole('button', {name: 'Add'})).toBeDisabled();
    await expect.element(milestone()).toHaveTextContent('No milestone');
  });

  it('says it starts in the first column not yet started, wherever it is', async () => {
    await openEditor({}, async ({task, backend}) => {
      const board = await backend.api.tasks.board.getBoard({taskId: task.id});
      const column = (name: string) =>
        backend.columns.find(
          c => c.workflowId === board!.workflow.id && c.name === name,
        )!;
      column('To do').category = 'started';
      column('In progress').category = 'unstarted';
    });

    await expect
      .element(form('Add W1').getByText('It starts in In progress'))
      .toBeVisible();
  });

  it('says nothing of where it starts when the task has no board', async () => {
    await openEditor({}, async ({task, backend}) => {
      backend.workflows.splice(
        backend.workflows.findIndex(w => w.taskId === task.id),
        1,
      );
    });

    await expect.element(form('Add W1')).toBeVisible();
    await expect
      .element(page.getByText(/It starts in/))
      .not.toBeInTheDocument();
  });

  it('puts a new one in the milestone it is added to', async () => {
    await openEditor({milestone: 2});

    await expect.element(milestone()).toHaveTextContent('M2 Tokens are kept');
  });

  it('offers no milestone, then each milestone by number', async () => {
    const {backend, queryClient, task} = await openEditor();
    const trpc = createTrpc(createApi(fakeLink(backend.api)), queryClient);
    queryClient.setQueryData(
      trpc.tasks.milestones.listMilestones.queryKey({taskId: task.id}),
      old =>
        old!
          .map(m => (m.number === 2 ? {...m, title: 'Tokens are stored'} : m))
          .reverse(),
    );

    await milestone().click();
    await expect
      .element(page.getByRole('option', {name: 'M2 Tokens are stored'}))
      .toBeVisible();

    expect(
      page
        .getByRole('option')
        .elements()
        .map(option => option.textContent),
    ).toEqual(['No milestone', 'M1 Sign-in works', 'M2 Tokens are stored']);
  });

  it('sends its title, description, milestone and the goals picked, by number', async () => {
    const {backend, task, onDone} = await openEditor({milestone: 1});

    await page.getByLabelText('Title').fill('Store refresh tokens');
    await page.getByLabelText('Description').fill('In the OS keychain');
    await milestone().click();
    await page.getByRole('option', {name: 'M2 Tokens are kept'}).click();
    await goal('G2 Sessions survive a restart').click();
    await goal('G1 People sign in with Google').click();
    await page.getByRole('button', {name: 'Add'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([
      {
        taskId: task.id,
        title: 'Store refresh tokens',
        description: 'In the OS keychain',
        milestone: 2,
        goals: [1, 2],
      },
    ]);
  });

  it('sends no milestone and only the goals still picked', async () => {
    const {backend, task, onDone} = await openEditor({milestone: 1});

    await page.getByLabelText('Title').fill('Spike');
    await milestone().click();
    await page.getByRole('option', {name: 'No milestone'}).click();
    await goal('G1 People sign in with Google').click();
    await goal('G2 Sessions survive a restart').click();
    await goal('G1 People sign in with Google').click();
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([
      {
        taskId: task.id,
        title: 'Spike',
        description: '',
        milestone: null,
        goals: [2],
      },
    ]);
  });

  it('asks for no goals when the task has none', async () => {
    await openEditor({}, undefined, {goals: false});

    await expect.element(form('Add W1')).toBeVisible();
    await expect
      .element(page.getByRole('group', {name: 'Goals it serves'}))
      .not.toBeInTheDocument();
  });

  it('lists the goals it can serve by number', async () => {
    const {backend, queryClient, task} = await openEditor();
    const trpc = createTrpc(createApi(fakeLink(backend.api)), queryClient);
    queryClient.setQueryData(
      trpc.tasks.goals.listGoals.queryKey({taskId: task.id}),
      old =>
        old!
          .map(g =>
            g.number === 2 ? {...g, text: 'Sessions survive a reboot'} : g,
          )
          .reverse(),
    );

    await expect
      .element(
        page.getByRole('checkbox', {name: 'G2 Sessions survive a reboot'}),
      )
      .toBeVisible();
    expect(
      page.getByRole('group', {name: 'Goals it serves'}).element().textContent,
    ).toBe(
      'Goals it servesG1 People sign in with GoogleG2 Sessions survive a reboot',
    );
  });

  it('can’t add a title of only spaces', async () => {
    await openEditor();

    await page.getByLabelText('Title').fill('   ');

    await expect
      .element(page.getByRole('button', {name: 'Add'}))
      .toBeDisabled();
  });

  it('closes without sending on Cancel or Esc', async () => {
    const {backend, onDone} = await openEditor();

    await page.getByLabelText('Title').fill('Spike');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await userEvent.keyboard('{Escape}');

    expect(onDone).toHaveBeenCalledTimes(2);
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([]);
  });

  it('says why an add is refused, staying open', async () => {
    const {backend, task, onDone} = await openEditor();

    await page.getByLabelText('Title').fill('Spike');
    backend.tasks.splice(0, 1);
    await page.getByRole('button', {name: 'Add'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${task.id}".`);
    await expect.element(form('Add W1')).toBeVisible();
    expect(onDone).not.toHaveBeenCalled();
  });
});

describe('WorkItemEditor, editing', () => {
  /** W2 in M2, serving G2, with a description, after W1. */
  const oneItem = async ({task, backend}: Seeded) => {
    await backend.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'Spike',
    });
    await backend.api.tasks.workItems.addWorkItem({
      taskId: task.id,
      title: 'Store refresh tokens',
      description: 'In the OS keychain',
      milestone: 2,
      goals: [2],
    });
  };

  it('opens with what the work item has', async () => {
    await openEditor({edit: 2, milestone: 1}, oneItem);

    const edit = form('Edit W2');
    await expect
      .element(edit.getByText('Its agent reads the change on its next turn'))
      .toBeVisible();
    await expect
      .element(edit.getByLabelText('Title'))
      .toHaveValue('Store refresh tokens');
    await expect
      .element(edit.getByLabelText('Description'))
      .toHaveValue('In the OS keychain');
    await expect.element(milestone()).toHaveTextContent('M2 Tokens are kept');
    await expect
      .element(goal('G1 People sign in with Google'))
      .not.toBeChecked();
    await expect.element(goal('G2 Sessions survive a restart')).toBeChecked();
    await expect
      .element(edit.getByRole('button', {name: 'Save'}))
      .toBeEnabled();
  });

  it('opens with no milestone for one in none', async () => {
    await openEditor({edit: 1}, async ({task, backend}) => {
      await backend.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Spike',
      });
    });

    await expect.element(milestone()).toHaveTextContent('No milestone');
  });

  it('saves its changes under its number', async () => {
    const {backend, task, onDone} = await openEditor({edit: 2}, oneItem);

    await page.getByLabelText('Title').fill('Keep refresh tokens');
    await milestone().click();
    await page.getByRole('option', {name: 'M1 Sign-in works'}).click();
    await goal('G1 People sign in with Google').click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(callsTo(backend, 'tasks.workItems.updateWorkItem')).toEqual([
      {
        taskId: task.id,
        number: 2,
        title: 'Keep refresh tokens',
        description: 'In the OS keychain',
        milestone: 1,
        goals: [1, 2],
      },
    ]);
    expect(callsTo(backend, 'tasks.workItems.addWorkItem')).toEqual([]);
  });

  it('says why a save is refused, staying open', async () => {
    const {backend, onDone} = await openEditor({edit: 2}, oneItem);

    backend.workItems.splice(
      backend.workItems.findIndex(w => w.number === 2),
      1,
    );
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The task has no work item W2.');
    expect(onDone).not.toHaveBeenCalled();
  });
});
