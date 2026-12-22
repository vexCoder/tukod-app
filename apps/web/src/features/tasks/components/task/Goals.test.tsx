import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {createApi} from '@/lib/api';
import {createTrpc} from '@/lib/trpc';
import type {FakeBackend} from '@/testing/fake-backend';
import {fakeLink} from '@/testing/fake-link';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {type LockedBy, ReadOnly} from '../../hooks/read-only';
import {Goals} from './Goals';

/** The goals of a task with the goals given, added in that order. */
async function openGoals(
  goals: Array<{text: string; description?: string}> = [],
  seed?: (backend: FakeBackend, taskId: string) => Promise<unknown>,
  locked: LockedBy = null,
) {
  let taskId = '';
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const {projectId} = withProject(backend, 'tukod');
    ({id: taskId} = await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
    }));
    for (const goal of goals) {
      await backend.api.tasks.goals.addGoal({taskId, ...goal});
    }
    await seed?.(backend, taskId);
    return (
      <ReadOnly value={locked}>
        <Goals taskId={taskId} />
      </ReadOnly>
    );
  });
  await expect.element(section()).toBeVisible();
  return {...mounted, taskId};
}

const section = () => page.getByRole('region', {name: 'Goals'});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
/** The goals' numbers, top to bottom. */
const numbers = () =>
  section()
    .getByText(/^G\d+$/)
    .elements()
    .map(element => element.textContent);

/** Whether Add goal shows: it is there at all times, but faded out. */
const addShown = () =>
  getComputedStyle(
    section().getByRole('button', {name: 'Add goal'}).element().parentElement!,
  ).opacity === '1';

const TWO = [
  {
    text: 'People sign in with Google',
    description: 'Through its consent screen',
  },
  {text: 'Sessions survive a restart'},
];

describe('Goals', () => {
  it('lists the goals, each with what it means, and how many there are', async () => {
    await openGoals(TWO);

    await expect.element(section().getByText('2', {exact: true})).toBeVisible();
    expect(numbers()).toEqual(['G1', 'G2']);
    await expect
      .element(section().getByText('Through its consent screen'))
      .toBeVisible();
  });

  it('lists them by number whatever order they come in', async () => {
    const {backend, queryClient, taskId} = await openGoals(TWO);
    const trpc = createTrpc(createApi(fakeLink(backend.api)), queryClient);

    queryClient.setQueryData(
      trpc.tasks.goals.listGoals.queryKey({taskId}),
      old =>
        old!
          .map(g =>
            g.number === 2 ? {...g, text: 'Sessions survive a reboot'} : g,
          )
          .reverse(),
    );

    await expect
      .element(section().getByText('Sessions survive a reboot'))
      .toBeVisible();
    expect(numbers()).toEqual(['G1', 'G2']);
  });

  it('shows no count, and Add goal at all times, when there are none', async () => {
    await openGoals();

    expect(
      section().getByRole('heading', {name: 'Goals'}).element().parentElement!
        .textContent,
    ).toBe('Goals');
    await expect.poll(addShown).toBe(true);
  });

  it('shows Add goal only while the section is hovered once there are goals', async () => {
    await openGoals(TWO);

    expect(addShown()).toBe(false);
    await section().getByText('Sessions survive a restart').hover();
    await expect.poll(addShown).toBe(true);
  });

  it('adds the next goal, after the highest number, from Add goal or the +', async () => {
    const {backend, taskId} = await openGoals(TWO, (b, id) =>
      b.api.tasks.goals.removeGoal({taskId: id, number: 1}),
    );

    await section().getByRole('button', {name: 'Add to Goals'}).click();
    const form = page.getByRole('form', {name: 'Add G3'});
    await expect.element(form.getByLabelText('Goal')).toHaveFocus();
    await expect
      .element(form.getByText('Description is optional'))
      .toBeVisible();
    await form.getByLabelText('Goal').fill('Sign-out clears every token');
    await form.getByLabelText('Description').fill('Nothing is left');
    await form.getByRole('button', {name: 'Add'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.goals.addGoal')).toEqual([
      {
        taskId,
        text: 'Sign-out clears every token',
        description: 'Nothing is left',
      },
    ]);
    await expect
      .element(section().getByText('Sign-out clears every token'))
      .toBeVisible();
    await expect
      .element(section().getByRole('button', {name: 'Add goal'}))
      .toBeInTheDocument();
  });

  it('can’t add a goal of only spaces', async () => {
    await openGoals();

    await section().getByRole('button', {name: 'Add goal'}).click();
    const form = page.getByRole('form', {name: 'Add G1'});
    await expect
      .element(form.getByRole('button', {name: 'Add'}))
      .toBeDisabled();
    await form.getByLabelText('Goal').fill('   ');

    await expect
      .element(form.getByRole('button', {name: 'Add'}))
      .toBeDisabled();
  });

  it('adds nothing on Cancel or Esc', async () => {
    const {backend} = await openGoals();

    await section().getByRole('button', {name: 'Add goal'}).click();
    await page.getByLabelText('Goal').fill('Every session ends');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect
      .element(page.getByRole('form', {name: 'Add G1'}))
      .not.toBeInTheDocument();

    await section().getByRole('button', {name: 'Add goal'}).click();
    await page.getByLabelText('Goal').fill('Every session ends');
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('form', {name: 'Add G1'}))
      .not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.goals.addGoal')).toEqual([]);
  });

  it('says why an add is refused, keeping the editor open', async () => {
    const {backend, taskId} = await openGoals();

    await section().getByRole('button', {name: 'Add goal'}).click();
    await page.getByLabelText('Goal').fill('Every session ends');
    backend.tasks.splice(0, 1);
    await page.getByRole('button', {name: 'Add'}).click();

    await expect
      .element(section().getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect
      .element(page.getByRole('form', {name: 'Add G1'}))
      .toBeVisible();
  });

  it('edits a goal in place with what it has, and saves it', async () => {
    const {backend, taskId} = await openGoals(TWO);

    await section().getByRole('button', {name: 'Edit G1'}).click();
    const form = page.getByRole('form', {name: 'Edit G1'});
    await expect
      .element(form.getByLabelText('Goal'))
      .toHaveValue('People sign in with Google');
    await expect
      .element(form.getByLabelText('Description'))
      .toHaveValue('Through its consent screen');
    await form.getByLabelText('Goal').fill('People sign in with Google, once');
    await form.getByRole('button', {name: 'Save'}).click();

    await expect.element(form).not.toBeInTheDocument();
    expect(callsTo(backend, 'tasks.goals.updateGoal')).toEqual([
      {
        taskId,
        number: 1,
        text: 'People sign in with Google, once',
        description: 'Through its consent screen',
      },
    ]);
    await expect
      .element(section().getByText('People sign in with Google, once'))
      .toBeVisible();
  });

  it('can’t save a goal emptied, and keeps it as it was on Cancel', async () => {
    const {backend} = await openGoals(TWO);

    await section().getByRole('button', {name: 'Edit G2'}).click();
    const form = page.getByRole('form', {name: 'Edit G2'});
    await form.getByLabelText('Goal').fill(' ');
    await expect
      .element(form.getByRole('button', {name: 'Save'}))
      .toBeDisabled();
    await form.getByRole('button', {name: 'Cancel'}).click();

    await expect
      .element(section().getByText('Sessions survive a restart'))
      .toBeVisible();
    expect(callsTo(backend, 'tasks.goals.updateGoal')).toEqual([]);
  });

  it('removes a goal', async () => {
    const {backend, taskId} = await openGoals(TWO);

    await section().getByRole('button', {name: 'Remove G1'}).click();

    await expect
      .element(section().getByText('People sign in with Google'))
      .not.toBeInTheDocument();
    expect(numbers()).toEqual(['G2']);
    await expect.element(section().getByText('1', {exact: true})).toBeVisible();
    expect(callsTo(backend, 'tasks.goals.removeGoal')).toEqual([
      {taskId, number: 1},
    ]);
  });

  it('says why a remove is refused under the goal, until it is opened to edit', async () => {
    const {backend, taskId} = await openGoals(TWO);
    // An agent removes it meanwhile, before the plan hears.
    backend.goals.splice(0, 1);

    await section().getByRole('button', {name: 'Remove G1'}).click();

    await expect
      .element(section().getByRole('alert'))
      .toHaveTextContent('The task has no goal G1.');
    expect(callsTo(backend, 'tasks.goals.removeGoal')).toEqual([
      {taskId, number: 1},
    ]);

    await section().getByRole('button', {name: 'Edit G1'}).click();
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect
      .element(section().getByRole('button', {name: 'Edit G1'}))
      .toBeVisible();
    await expect.element(section().getByRole('alert')).not.toBeInTheDocument();
  });

  it.each(['cancelled', 'approved'] as const)(
    'can only be read on a task that is %s: nothing adds, edits or removes a goal',
    async locked => {
      await openGoals(TWO, undefined, locked);

      expect(numbers()).toEqual(['G1', 'G2']);
      expect(section().getByRole('button').elements()).toEqual([]);
    },
  );
});
