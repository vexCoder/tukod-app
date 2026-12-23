import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {addItem, seedTask, type Seeded} from '@/features/tasks/testing/seed';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter} from '@/testing/render-app';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

interface Listed extends Seeded {
  /** Each task's id, by title. */
  id: Record<string, string>;
}

/** tukod with TUK-1 Google auth in progress, a fix in To do, one in Done, and one cancelled. */
async function seedList(b: FakeBackend): Promise<Listed> {
  const seeded = await seedTask(b);
  const {projectId, taskId, column} = seeded;
  const add = async (title: string, type: 'fix' | 'docs' | 'chore') =>
    (await b.api.tasks.createTask({projectId, title, type})).id;
  await addItem(b, seeded, 'Users table', {status: 'done'});
  await addItem(b, seeded, 'Callback route');
  b.changeTask(taskId, {columnId: column.doing});
  const id = {
    'Google auth': taskId,
    'Stop runs': await add('Stop runs', 'fix'),
    'Save chats': await add('Save chats', 'docs'),
    'Old idea': await add('Old idea', 'chore'),
  };
  b.changeTask(id['Save chats'], {columnId: column.done});
  await b.api.tasks.cancelTask({id: id['Old idea']});
  return {...seeded, id};
}

async function openList(
  path = ({projectId}: Listed) => `/projects/${projectId}/list`,
) {
  let listed!: Listed;
  const app = await renderAppAfter(async b => {
    listed = await seedList(b);
    return path(listed);
  });
  return {...app, ...listed};
}

const main = () => page.getByRole('main');
const bar = () => page.getByRole('banner');
const sidebar = () => page.getByRole('navigation', {name: 'tukod pages'});
/** The bands and the rows under them, top to bottom, by name. */
const rows = () =>
  [
    ...main()
      .element()
      .querySelectorAll('button[aria-expanded], a[href*="/tasks/"]'),
  ].map(row => row.getAttribute('aria-label') ?? row.textContent);

const pick = async (filter: string, value: string) => {
  await bar().getByRole('button', {name: filter}).click();
  await page.getByRole('option', {name: value}).click();
  await userEvent.keyboard('{Escape}');
};

describe('the project’s list', () => {
  it('shows the board’s tasks by column, in the workflow’s order, without the cancelled', async () => {
    await openList();

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'List'}))
      .toBeVisible();
    await expect.element(bar().getByText('3', {exact: true})).toBeVisible();
    expect(rows()).toEqual([
      'To do, 1',
      'Stop runs',
      'In progress, 1',
      'Google auth',
      'Done, 1',
      'Save chats',
    ]);
  });

  it('folds a group from its band', async () => {
    await openList();

    await main().getByRole('button', {name: 'In progress, 1'}).click();

    await expect
      .element(main().getByRole('link', {name: 'Google auth'}))
      .not.toBeInTheDocument();
    await expect
      .element(main().getByRole('link', {name: 'Stop runs'}))
      .toBeVisible();
  });

  it('opens a task from its row, and comes back to the list', async () => {
    const {history, projectId, id} = await openList();

    await main().getByRole('link', {name: 'Google auth'}).click();
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/tasks/${id['Google auth']}`);
    await bar().getByRole('link', {name: 'Back to List'}).click();

    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${projectId}/list`);
  });

  it('shares the filters picked with the board', async () => {
    await openList();

    await pick('Type', 'fix');
    await expect.poll(rows).toEqual(['To do, 1', 'Stop runs']);
    await sidebar()
      .getByRole('link', {name: /^Board/})
      .click();

    await expect
      .element(bar().getByRole('heading', {level: 1, name: 'Board'}))
      .toBeVisible();
    expect(
      main()
        .getByRole('article')
        .elements()
        .map(card => card.getAttribute('aria-label')),
    ).toEqual(['TUK-2 Stop runs']);
  });

  it('shows the cancelled once Cancelled is picked, and says so when nothing passes', async () => {
    await openList();

    await pick('Status', 'Cancelled');
    await expect.poll(rows).toEqual(['To do, 1', 'Old idea']);
    await pick('Type', 'fix');

    await expect
      .element(main().getByRole('heading', {name: 'Nothing to show'}))
      .toBeVisible();
  });

  it('moves a row to its new group as its task moves, and says what its agent does', async () => {
    const {backend, id, column} = await openList();

    backend.changeTask(id['Stop runs']!, {columnId: column.doing});
    await expect
      .poll(rows)
      .toEqual([
        'In progress, 2',
        'Google auth',
        'Stop runs',
        'Done, 1',
        'Save chats',
      ]);
    await backend.api.tasks.questions.askQuestion({
      taskId: id['Stop runs']!,
      text: 'Which folder?',
    });

    await expect
      .element(main().getByText('Needs you: Which folder?'))
      .toBeVisible();
  });

  it('moves a task from its row’s menu', async () => {
    await openList();

    await main()
      .getByRole('link', {name: 'Stop runs'})
      .click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Move to'}).hover();
    await page.getByRole('menuitem', {name: 'In progress'}).click();

    await expect
      .poll(rows)
      .toEqual([
        'In progress, 2',
        'Google auth',
        'Stop runs',
        'Done, 1',
        'Save chats',
      ]);
  });

  it('is where the project opens again, once it was used last', async () => {
    const {history, projectId} = await openList();
    const at = (page: string) => `/projects/${projectId}/${page}`;

    history.push(`/projects/${projectId}`);
    await expect.poll(() => history.location.pathname).toBe(at('list'));
    await sidebar()
      .getByRole('link', {name: /^Board/})
      .click();
    await expect.poll(() => history.location.pathname).toBe(at('tasks'));
    history.push('/');

    await expect.poll(() => history.location.pathname).toBe(at('tasks'));
  });

  it('says a project with no tasks has none, with a way to make one', async () => {
    await renderAppAfter(async b => {
      b.addRepo('W:\\work\\new');
      const {id} = b.addProject({name: 'new', path: 'W:\\work\\new'});
      return `/projects/${id}/list`;
    });

    await expect
      .element(main().getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await main().getByRole('button', {name: 'New task'}).click();
    await expect
      .element(page.getByRole('dialog', {name: 'New task'}))
      .toBeVisible();
  });

  it('asks for a workflow when the project has none', async () => {
    await renderAppAfter(async b => {
      const {projectId} = await seedTask(b);
      b.projects.find(p => p.id === projectId)!.workflowId = null;
      return `/projects/${projectId}/list`;
    });

    await expect
      .element(main().getByRole('heading', {name: 'No workflow yet'}))
      .toBeVisible();
  });
});
