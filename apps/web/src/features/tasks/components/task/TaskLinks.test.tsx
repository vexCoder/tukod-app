import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {lockedBy, ReadOnly} from '../../hooks/read-only';
import {callsTo, type Seeded, seedTask, WithTask} from '../../testing/seed';
import {Related, Requires} from './TaskLinks';

type Add = (title: string) => Promise<string>;

/** What TUK-1 requires and is related to, once `more` has made some tasks. */
async function open(
  more?: (b: FakeBackend, seeded: Seeded, add: Add) => unknown,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    const {projectId, taskId} = seeded;
    await more?.(b, seeded, async title => {
      const task = await b.api.tasks.createTask({
        projectId,
        title,
        type: 'feat',
      });
      return task.id;
    });
    return (
      <WithTask taskId={taskId}>
        {({task, card}) => (
          <ReadOnly value={lockedBy(task)}>
            <Requires task={card} />
            <Related task={card} />
          </ReadOnly>
        )}
      </WithTask>
    );
  });
  return {...mounted, ...seeded};
}

const property = (name: string) => page.getByRole('region', {name});
/** The keys of the tasks a property names. */
const keys = (name: string) => () =>
  property(name)
    .getByRole('link')
    .elements()
    .map(link => link.textContent);
const chip = (name: string, key: string) =>
  property(name).getByRole('link', {name: key, exact: true});
const add = () =>
  property('Requires').getByRole('button', {name: 'Add a task it requires'});

describe('Requires', () => {
  it('names the tasks to be done first, each a link that says where it is', async () => {
    const {projectId} = await open(async (b, {taskId, column}, make) => {
      const two = await make('Find accounts');
      b.changeTask(two, {columnId: column.done});
      b.needs.set(taskId, [two]);
    });

    await expect.poll(keys('Requires')).toEqual(['TUK-2']);
    await expect
      .element(property('Requires').getByTitle('Find accounts · Done'))
      .toBeVisible();
    expect(chip('Requires', 'TUK-2').element().getAttribute('href')).toContain(
      `/projects/${projectId}/tasks/`,
    );
    expect(
      chip('Requires', 'TUK-2')
        .element()
        .querySelector('[data-color]')
        ?.getAttribute('data-color'),
    ).toBe('green');
  });

  it('adds one from the project’s other tasks and takes one off, saving each at once', async () => {
    let [two, three] = ['', ''];
    const {backend, taskId} = await open(async (_, __, make) => {
      two = await make('Find accounts');
      three = await make('Sign out');
    });
    await expect.element(add()).toHaveTextContent('Add task');

    await add().click();
    await expect
      .poll(() =>
        page
          .getByRole('option')
          .elements()
          .map(option => option.textContent),
      )
      .toEqual(['TUK-3Sign out', 'TUK-2Find accounts']);
    await page.getByRole('option', {name: /Find accounts/}).click();
    await page.getByRole('option', {name: /Sign out/}).click();
    await expect.poll(keys('Requires')).toEqual(['TUK-2', 'TUK-3']);
    await property('Requires')
      .getByRole('button', {name: 'Remove TUK-2'})
      .click();

    await expect.poll(keys('Requires')).toEqual(['TUK-3']);
    expect(callsTo(backend, 'tasks.updateTask')).toEqual([
      {id: taskId, needs: [two]},
      {id: taskId, needs: [two, three]},
      {id: taskId, needs: [three]},
    ]);
  });

  it('goes back to what it was when it is refused, and says why', async () => {
    const {backend, taskId} = await open((_, __, make) =>
      make('Find accounts'),
    );
    await expect.element(add()).toBeVisible();
    backend.tasks.splice(
      backend.tasks.findIndex(t => t.id === taskId),
      1,
    );

    await add().click();
    await page.getByRole('option', {name: /Find accounts/}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no task "${taskId}".`);
    await expect.poll(keys('Requires')).toEqual([]);
  });

  it('only names them on a cancelled task, and isn’t there with none', async () => {
    const {backend, taskId} = await open(async (b, seeded, make) => {
      b.needs.set(seeded.taskId, [await make('Find accounts')]);
      await b.api.tasks.cancelTask({id: seeded.taskId});
    });

    await expect.poll(keys('Requires')).toEqual(['TUK-2']);
    expect(add().elements()).toEqual([]);
    expect(page.getByRole('button').elements()).toEqual([]);

    backend.needs.set(taskId, []);
    backend.changeTask(taskId, {});
    await expect.element(property('Requires')).not.toBeInTheDocument();
  });
});

describe('Related', () => {
  it('names them, each saying where it is and why', async () => {
    await open(async (b, {taskId}, make) => {
      const two = await make('Invite by link');
      b.related.set(taskId, [{id: two, why: 'Both change sign-in/'}]);
    });

    await expect.poll(keys('Related')).toEqual(['TUK-2']);
    await expect
      .element(chip('Related', 'TUK-2'))
      .toHaveAttribute(
        'title',
        'Invite by link · To do · Both change sign-in/',
      );
  });

  it('shows five, and the rest when asked', async () => {
    await open(async (b, {taskId}, make) => {
      const related = [];
      for (const title of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) {
        related.push({id: await make(title), why: 'Both about billing'});
      }
      b.related.set(taskId, related);
    });

    await expect
      .poll(keys('Related'))
      .toEqual(['TUK-2', 'TUK-3', 'TUK-4', 'TUK-5', 'TUK-6']);
    await page.getByRole('button', {name: '2 more'}).click();
    expect(keys('Related')()).toHaveLength(7);
    expect(page.getByRole('button', {name: /more$/}).elements()).toEqual([]);
  });

  it('is not there for a task that has to do with none', async () => {
    const {backend} = await open();
    await expect
      .poll(() => backend.calls.some(c => c.path === 'tasks.listLinks'))
      .toBe(true);
    await expect.element(property('Related')).not.toBeInTheDocument();
  });
});
