import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {TagsScreen} from './TagsScreen';

// The design's window: wide enough for a row's line and counts.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** linkhq's tags, as `seed` leaves them. */
async function openTags(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return <TagsScreen projectId={projectId} />;
  });
  await expect.element(page.getByRole('heading', {name: 'Tags'})).toBeVisible();
  return {...mounted, projectId};
}

/** Three tags: api on a fact, db on a work item, ui on nothing. */
async function threeTags(backend: FakeBackend, projectId: string) {
  const {facts, tags} = backend.api.projects;
  const ui = await tags.addTag({projectId, name: 'ui'});
  const db = await tags.addTag({projectId, name: 'db'});
  const api = await tags.addTag({projectId, name: 'api'});
  await facts.setFact({
    projectId,
    key: 'rule.never-call-xero',
    label: 'Never call Xero',
    value: '',
    tagIds: [api.id],
  });
  const task = await backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
  await backend.api.tasks.workItems.addWorkItem({
    taskId: task.id,
    title: 'Keep sessions',
    tagIds: [db.id],
  });
  return {ui, db, api};
}

/** What was asked of the backend, but for what the screen read. */
const changes = (backend: FakeBackend) =>
  backend.calls.filter(call => !/\.(list|get)[A-Z]/.test(call.path));

const row = (name: string) => page.getByRole('button', {name, exact: true});
const nameField = () => page.getByRole('textbox', {name: 'Name'});
const bar = () => page.getByRole('banner', {name: 'Window bar'});

async function startRenaming(name: string) {
  await row(name).hover();
  await page.getByRole('button', {name: `Rename ${name}`}).click();
}

describe('TagsScreen', () => {
  it('counts the tags in the window bar, with what keeps them', async () => {
    await openTags(threeTags);

    await expect
      .element(bar())
      .toHaveTextContent('Tags3· you and the chat keep these');
  });

  it('ends the list with Add tag, which opens the new tag’s editor there; the window bar adds nothing', async () => {
    await openTags(threeTags);
    const add = page.getByRole('button', {name: 'Add tag'});

    expect(bar().getByRole('button').elements()).toEqual([]);
    expect(
      add.element().getBoundingClientRect().top -
        row('ui').element().getBoundingClientRect().bottom,
    ).toBeGreaterThanOrEqual(0);
    await add.click();

    await expect.element(nameField()).toHaveFocus();
    await expect.element(add).not.toBeInTheDocument();
    expect(nameField().element().getBoundingClientRect().top).toBeGreaterThan(
      row('ui').element().getBoundingClientRect().bottom,
    );
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(add).toBeVisible();
  });

  it('says one fact and one work item in the singular', async () => {
    await openTags(threeTags);

    await expect.element(page.getByLabelText('1 fact')).toBeVisible();
    await expect.element(page.getByLabelText('1 work item')).toBeVisible();
    expect(page.getByLabelText('0 facts').elements()).toHaveLength(2);
    expect(page.getByLabelText('0 work items').elements()).toHaveLength(2);
  });

  it('says nothing keeps a tag that is on nothing, while it is renamed', async () => {
    await openTags(threeTags);

    await startRenaming('ui');

    await expect.element(page.getByText('Nothing has it yet')).toBeVisible();
    await expect.element(nameField()).toHaveValue('ui');
    await expect.element(nameField()).toHaveFocus();
  });

  it('holds one editor open at a time: adding closes a rename, and renaming closes the add', async () => {
    await openTags(threeTags);

    await startRenaming('db');
    await expect.element(nameField()).toHaveValue('db');
    await page.getByRole('button', {name: 'Add tag'}).click();

    await expect.element(nameField()).toHaveValue('');
    expect(page.getByRole('textbox', {name: 'Name'}).elements()).toHaveLength(
      1,
    );
    await expect.element(row('db')).toBeVisible();

    await startRenaming('api');
    await expect.element(nameField()).toHaveValue('api');
    expect(page.getByRole('textbox', {name: 'Name'}).elements()).toHaveLength(
      1,
    );
    await expect
      .element(page.getByText('Facts and work items can be tagged with it'))
      .not.toBeInTheDocument();
  });

  it('adds the first tag from the button of the empty list', async () => {
    const {backend, projectId} = await openTags();

    await expect
      .element(page.getByRole('heading', {name: 'No tags yet'}))
      .toBeVisible();
    await page.getByRole('button', {name: 'Add tag'}).click();

    await expect
      .element(page.getByRole('heading', {name: 'No tags yet'}))
      .not.toBeInTheDocument();
    await nameField().fill(' deploy ');
    await userEvent.keyboard('{Enter}');

    await expect.element(row('deploy')).toBeVisible();
    await expect.element(nameField()).not.toBeInTheDocument();
    expect(changes(backend)).toEqual([
      {path: 'projects.tags.addTag', input: {projectId, name: ' deploy '}},
    ]);
  });

  it('clears a refused name’s reason as soon as you type', async () => {
    await openTags(threeTags);

    await startRenaming('db');
    await nameField().fill('api');
    await page.getByRole('button', {name: 'Rename'}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The project already has a tag "api".');
    await nameField().click();
    await userEvent.keyboard('s');

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    await expect.element(nameField()).not.toBeInvalid();
  });

  it('gives up a rename with Esc or Cancel, asking nothing', async () => {
    const {backend} = await openTags(threeTags);

    await startRenaming('db');
    await nameField().fill('database');
    await userEvent.keyboard('{Escape}');
    await expect.element(nameField()).not.toBeInTheDocument();
    await startRenaming('db');
    await expect.element(nameField()).toHaveValue('db');
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(nameField()).not.toBeInTheDocument();
    await expect.element(row('db')).toBeVisible();
    expect(changes(backend)).toEqual([]);
  });

  it('asks before removing a tag on something, by its name and what it comes off', async () => {
    const {backend} = await openTags(threeTags);
    const api = backend.tags.find(tag => tag.name === 'api')!;
    const dialog = page.getByRole('alertdialog', {name: 'Remove api?'});

    await row('api').hover();
    await page.getByRole('button', {name: 'Remove api'}).click();

    await expect
      .element(dialog.getByText('It comes off its 1 fact.'))
      .toBeVisible();
    expect(changes(backend)).toEqual([]);
    await dialog.getByRole('button', {name: /Remove tag/}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    await expect.element(row('api')).not.toBeInTheDocument();
    expect(changes(backend)).toEqual([
      {path: 'projects.tags.removeTag', input: {id: api.id}},
    ]);
  });

  it('says why a removal was refused, and keeps the tag', async () => {
    const {backend} = await openTags(threeTags);
    // The chat removed it a moment ago; the list still shows it.
    const at = backend.tags.findIndex(tag => tag.name === 'ui');
    const [ui] = backend.tags.splice(at, 1);

    await row('ui').hover();
    await page.getByRole('button', {name: 'Remove ui'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no tag "${ui!.id}".`);
    await expect.element(row('ui')).toBeVisible();
  });
});
