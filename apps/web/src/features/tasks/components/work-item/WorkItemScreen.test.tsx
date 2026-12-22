import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {addItem, type Seeded, seedTask} from '../../testing/seed';
import {WorkItemScreen} from './WorkItemScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const oneItem = (b: FakeBackend, seeded: Seeded) =>
  addItem(b, seeded, 'Google OAuth client');

/** The page of TUK-1's W`number`, once `more` has set the task up: with W1 without it. */
async function openScreen(
  number: number,
  more: (b: FakeBackend, seeded: Seeded) => Promise<unknown> = oneItem,
) {
  let seeded!: Seeded;
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await more(b, seeded);
    const {projectId, taskId} = seeded;
    return {
      ui: (
        <WorkItemScreen projectId={projectId} taskId={taskId} number={number} />
      ),
      route: '/projects/$projectId/tasks/$taskId/items/$number',
      path: `/projects/${projectId}/tasks/${taskId}/items/${number}`,
    };
  });
  await expect
    .element(page.getByRole('link', {name: /^Back to /}))
    .toBeVisible();
  return {...mounted, ...seeded};
}

const back = (to = 'TUK-1') => page.getByRole('link', {name: `Back to ${to}`});
const item = () => page.getByRole('article', {name: 'W1 Google OAuth client'});
const properties = () => page.getByRole('complementary', {name: 'Properties'});
const status = () => properties().getByRole('region', {name: 'Status'});
/** The page's sections, in order, by name. */
const sections = () =>
  Array.from(item().element().querySelectorAll('section[aria-label]'), s =>
    s.getAttribute('aria-label'),
  );

describe('WorkItemScreen', () => {
  it('says the task is gone', async () => {
    await openScreen(1, async b => {
      b.tasks.splice(0, 1);
    });

    await expect.element(back('Task')).toBeVisible();
    await expect
      .element(page.getByRole('heading', {name: 'This task is gone'}))
      .toBeVisible();
  });

  it('says the task has no such work item', async () => {
    await openScreen(7);

    await expect
      .element(page.getByRole('heading', {name: 'TUK-1 has no W7'}))
      .toBeVisible();
    expect(properties().elements()).toEqual([]);
  });

  it('shows it with its test cases beside its properties, and goes back to its task', async () => {
    const {history, projectId, taskId} = await openScreen(1);

    await expect
      .element(item().getByRole('heading', {name: 'Google OAuth client'}))
      .toBeVisible();
    await expect.element(properties()).toBeVisible();
    expect(sections()).toEqual(['Test cases']);
    await back().click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
  });

  it('has no Start, and takes no comments: its task does', async () => {
    await openScreen(1);

    await expect.element(item()).toBeVisible();
    expect(page.getByRole('button', {name: 'Start'}).elements()).toEqual([]);
    expect(page.getByRole('textbox').elements()).toEqual([]);
  });

  it('shows the changes asked for, and what its agent said it did', async () => {
    await openScreen(1, async (b, seeded) => {
      await oneItem(b, seeded);
      b.changeWorkItem(seeded.taskId, 1, {
        request: 'Check the state too.',
        outcome: 'The client refreshes its tokens.',
      });
    });

    expect(sections()).toEqual([
      'Changes asked for',
      'Outcome, from its agent',
      'Test cases',
    ]);
    await expect
      .element(item().getByRole('region', {name: 'Changes asked for'}))
      .toHaveTextContent('Changes asked forCheck the state too.');
    await expect
      .element(item().getByRole('region', {name: 'Outcome, from its agent'}))
      .toHaveTextContent(
        'Outcome, from its agentThe client refreshes its tokens.',
      );
  });

  it('follows its agent live: being done, then done with what it did', async () => {
    const {backend, taskId} = await openScreen(1);

    backend.startItem(taskId, 1);
    await expect.element(status()).toHaveTextContent('StatusBeing done now');
    backend.changeWorkItem(taskId, 1, {outcome: 'It signs in.'});
    backend.finishItem(taskId, 1);

    await expect.element(status()).toHaveTextContent('StatusDone');
    await expect.element(item().getByText('It signs in.')).toBeVisible();
  });

  it.each([
    [
      'Cancelled',
      (b: FakeBackend, taskId: string) => b.api.tasks.cancelTask({id: taskId}),
    ],
    ['Approved', async (b: FakeBackend, taskId: string) => b.approve(taskId)],
  ])('can only be read under the task’s %s banner', async (banner, close) => {
    await openScreen(1, async (b, seeded) => {
      await oneItem(b, seeded);
      await close(b, seeded.taskId);
    });

    await expect
      .element(page.getByRole('region', {name: banner}))
      .toBeVisible();
    expect(item().getByRole('button').elements()).toEqual([]);
    expect(properties().getByRole('button').elements()).toEqual([]);
  });

  it('goes to its task once it is removed', async () => {
    const {history, projectId, taskId} = await openScreen(1);

    await page.getByRole('button', {name: 'Remove W1'}).click();
    await page
      .getByRole('alertdialog')
      .getByRole('button', {name: 'Remove work item'})
      .click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${taskId}`);
  });
});
