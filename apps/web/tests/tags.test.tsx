import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a row's line and counts.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** linkhq on its Tags page, once `seed` has filled it in. */
async function openTags(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const app = await renderAppAfter(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return `/projects/${projectId}/tags`;
  });
  await expect.element(page.getByRole('heading', {name: 'Tags'})).toBeVisible();
  return {...app, projectId};
}

/**
 * Four tags: api on two facts and two work items, auth on one work item,
 * db on one fact, and ui on nothing.
 */
async function someTags(backend: FakeBackend, projectId: string) {
  const {facts, tags} = backend.api.projects;
  const ui = await tags.addTag({projectId, name: 'ui'});
  const db = await tags.addTag({projectId, name: 'db'});
  const api = await tags.addTag({projectId, name: 'api'});
  const auth = await tags.addTag({projectId, name: 'auth'});
  await facts.setFact({
    projectId,
    key: 'rule.never-call-xero',
    label: 'Never call Xero',
    value: 'It is production.',
    tagIds: [api.id],
  });
  await facts.setFact({
    projectId,
    key: 'rule.one-migration',
    label: 'One migration until the first release',
    value: '',
    tagIds: [db.id],
  });
  await facts.setFact({
    projectId,
    key: 'folder.routers',
    label: 'src/api/routers',
    value: 'the routes the UI calls',
    tagIds: [api.id],
  });
  const task = await backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  await backend.api.tasks.workItems.addWorkItem({
    taskId: task.id,
    title: 'Sign in with Google',
    tagIds: [api.id, auth.id],
  });
  await backend.api.tasks.workItems.addWorkItem({
    taskId: task.id,
    title: 'Refresh the token',
    tagIds: [api.id],
  });
  return {ui, db, api, auth};
}

/** The tags' names, top to bottom. */
const names = () =>
  page
    .getByRole('main')
    .getByRole('button', {name: /^[a-z-]+$/})
    .elements()
    .map(element => element.textContent);

describe('the tags page', () => {
  it('lists the tags by name, each with the facts it is on and how many facts and work items', async () => {
    await openTags(someTags);

    await expect
      .element(page.getByText('· you and the project chat keep these'))
      .toBeVisible();
    expect(names()).toEqual(['api', 'auth', 'db', 'ui']);
    await expect
      .element(page.getByRole('main'))
      .toHaveTextContent(
        'apiNever call Xero · src/api/routers22auth01dbOne migration until the first release10ui00',
      );
    await expect.element(page.getByLabelText('2 facts')).toBeVisible();
    await expect.element(page.getByLabelText('2 work items')).toBeVisible();
    await expect.element(page.getByLabelText('1 work item')).toBeVisible();
  });

  it('renames a tag in place, saying what keeps it, and the list shows it in its new place', async () => {
    const {backend} = await openTags(someTags);

    await page.getByRole('button', {name: 'auth', exact: true}).hover();
    await page.getByRole('button', {name: 'Rename auth'}).click();
    await expect
      .element(page.getByText('Its 1 work item keeps it, under the new name'))
      .toBeVisible();
    await expect.element(page.getByLabelText('Name')).toHaveValue('auth');
    await page.getByLabelText('Name').fill('google-oauth');
    await page.getByRole('button', {name: 'Rename'}).click();

    await expect.element(page.getByLabelText('Name')).not.toBeInTheDocument();
    await expect.poll(names).toEqual(['api', 'db', 'google-oauth', 'ui']);
    expect(backend.tags.map(t => t.name)).toEqual([
      'ui',
      'db',
      'api',
      'google-oauth',
    ]);
  });

  it('says why a name is refused, under it, and keeps the old one', async () => {
    const {backend} = await openTags(someTags);

    await page.getByRole('button', {name: 'db', exact: true}).click();
    await page.getByLabelText('Name').fill('api');
    await page.getByRole('button', {name: 'Rename'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The project already has a tag "api".');
    await expect
      .element(page.getByLabelText('Name'))
      .toHaveAttribute('aria-invalid', 'true');
    expect(backend.tags.map(t => t.name)).toEqual(['ui', 'db', 'api', 'auth']);
  });

  it('adds a tag from the window bar', async () => {
    const {backend, projectId} = await openTags(someTags);

    await page.getByRole('button', {name: 'Add tag'}).click();
    await expect
      .element(page.getByText('Facts and work items can be tagged with it'))
      .toBeVisible();
    await page.getByLabelText('Name').fill('deploy');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect.element(page.getByLabelText('Name')).not.toBeInTheDocument();
    await expect.poll(names).toEqual(['api', 'auth', 'db', 'deploy', 'ui']);
    expect(backend.tags.at(-1)).toMatchObject({projectId, name: 'deploy'});
  });

  it('removes a tag that is on nothing at once', async () => {
    const {backend} = await openTags(someTags);

    await page.getByRole('button', {name: 'ui', exact: true}).hover();
    await page.getByRole('button', {name: 'Remove ui'}).click();

    await expect.poll(names).toEqual(['api', 'auth', 'db']);
    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    expect(backend.tags.map(t => t.name)).toEqual(['db', 'api', 'auth']);
  });

  it('asks before removing a tag that is on something, then takes it off its facts and work items', async () => {
    const {backend} = await openTags(someTags);
    const dialog = page.getByRole('alertdialog', {name: 'Remove api?'});

    await page.getByRole('button', {name: 'api', exact: true}).hover();
    await page.getByRole('button', {name: 'Remove api'}).click();
    await expect
      .element(dialog.getByText('It comes off its 2 facts and 2 work items.'))
      .toBeVisible();
    await dialog.getByRole('button', {name: /Keep it/}).click();
    await expect.element(dialog).not.toBeInTheDocument();
    expect(backend.tags.map(t => t.name)).toContain('api');

    await page.getByRole('button', {name: 'api', exact: true}).hover();
    await page.getByRole('button', {name: 'Remove api'}).click();
    await dialog.getByRole('button', {name: /Remove tag/}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    await expect.poll(names).toEqual(['auth', 'db', 'ui']);
    const [ui, db, auth] = backend.tags;
    expect(backend.tags).toEqual([ui, db, auth]);
    expect(backend.facts.map(f => [f.key, f.tagIds])).toEqual([
      ['rule.never-call-xero', []],
      ['rule.one-migration', [db!.id]],
      ['folder.routers', []],
    ]);
    expect(backend.workItems.map(w => w.tagIds)).toEqual([[auth!.id], []]);
    expect(ui).toBeDefined();
  });

  it('says there are no tags yet', async () => {
    await openTags();

    await expect
      .element(page.getByRole('heading', {name: 'No tags yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'Tags name the parts of the project facts and work items are about.',
        ),
      )
      .toBeVisible();
  });
});
