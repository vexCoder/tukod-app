import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderAppAfter, withProject} from '@/testing/render-app';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const banner = () =>
  page.getByRole('region', {name: 'Logins to other computers'});

/** The board of a project whose .env connects to two other computers. */
async function openBoard() {
  let projectId = '';
  const app = await renderAppAfter(b => {
    ({projectId} = withProject(b, 'tukod'));
    b.addLiveLogins(projectId, 'DATABASE_URL', 'MONGO_URI');
    return Promise.resolve(`/projects/${projectId}/tasks`);
  });
  await expect
    .element(banner().getByText('2 logins in .env connect to other computers.'))
    .toBeVisible();
  return {...app, projectId};
}

describe('logins that connect to other computers', () => {
  it('are asked about over the tasks until each is settled where they are picked', async () => {
    await openBoard();

    await banner().getByRole('button', {name: 'Choose'}).click();
    const form = page.getByRole('form', {
      name: 'These connect to other computers',
    });
    await form
      .getByRole('radiogroup', {name: 'MONGO_URI'})
      .getByRole('radio', {name: 'Allow'})
      .click();
    await form.getByRole('button', {name: 'Save'}).click();
    await expect
      .element(form.getByRole('button', {name: 'Save'}))
      .not.toBeInTheDocument();
    await page.getByRole('link', {name: /^Board/}).click();

    await expect
      .element(page.getByRole('heading', {name: 'Board'}))
      .toBeVisible();
    await expect.element(banner()).not.toBeInTheDocument();
  });

  it('are kept out at once from there', async () => {
    const {backend, projectId} = await openBoard();

    await banner().getByRole('button', {name: 'Keep them out'}).click();

    await expect.element(banner()).not.toBeInTheDocument();
    expect(backend.projects.find(p => p.id === projectId)!.envLogins).toEqual([
      {name: 'DATABASE_URL', choice: 'leave_out', local: null},
      {name: 'MONGO_URI', choice: 'leave_out', local: null},
    ]);
  });
});
