import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {type Seeded, seedTask} from '../../testing/seed';
import {TaskLinks} from './TaskLinks';

type Add = (title: string) => Promise<string>;

/** TUK-1's linked tasks, once `more` has made some. */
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
    return <TaskLinks task={{id: taskId, projectId}} />;
  });
  return {...mounted, ...seeded};
}

/** What the line says, group by group. */
const says = () =>
  page
    .getByRole('term')
    .elements()
    .map(
      term => `${term.textContent}: ${term.nextElementSibling?.textContent}`,
    );
const chip = (key: string) => page.getByRole('link', {name: key, exact: true});

describe('TaskLinks', () => {
  it('says what it needs first, what waits for it and what it has to do with, each a link that says why', async () => {
    const {projectId} = await open(async (b, {taskId, column}, add) => {
      const [two, three, four] = [
        await add('Find accounts'),
        await add('Sign out'),
        await add('Invite by link'),
      ];
      b.changeTask(two, {columnId: column.done});
      b.needs.set(taskId, [two]);
      b.needs.set(three, [taskId]);
      b.related.set(taskId, [{id: four, why: 'Both change sign-in/'}]);
    });

    await expect
      .poll(says)
      .toEqual([
        'Needed first: TUK-2',
        'Waits for this: TUK-3',
        'Related: TUK-4',
      ]);
    await expect
      .element(chip('TUK-2'))
      .toHaveAttribute('title', 'Find accounts · Done');
    await expect
      .element(chip('TUK-4'))
      .toHaveAttribute(
        'title',
        'Invite by link · To do · Both change sign-in/',
      );
    expect(chip('TUK-4').element().getAttribute('href')).toContain(
      `/projects/${projectId}/tasks/`,
    );
    expect(
      chip('TUK-2')
        .element()
        .querySelector('[data-color]')
        ?.getAttribute('data-color'),
    ).toBe('green');
  });

  it('shows five related, and the rest when asked', async () => {
    await open(async (b, {taskId}, add) => {
      const related = [];
      for (const title of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) {
        related.push({id: await add(title), why: 'Both about billing'});
      }
      b.related.set(taskId, related);
    });

    await expect
      .poll(says)
      .toEqual(['Related: TUK-2TUK-3TUK-4TUK-5TUK-62 more']);
    await page.getByRole('button', {name: '2 more'}).click();
    expect(says()).toEqual(['Related: TUK-2TUK-3TUK-4TUK-5TUK-6TUK-7TUK-8']);
  });

  it('is not there for a task that has to do with none', async () => {
    const {backend} = await open();
    await expect
      .poll(() => backend.calls.some(c => c.path === 'tasks.listLinks'))
      .toBe(true);
    await expect.element(page.getByRole('term')).not.toBeInTheDocument();
  });
});
