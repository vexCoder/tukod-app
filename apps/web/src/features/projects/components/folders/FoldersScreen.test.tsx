import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {FoldersScreen} from './FoldersScreen';

// The design's window: wide enough for a folder's path and its line.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const REPO = 'W:\\Projects\\ts\\tukod';
const PLANS = 'W:\\Projects\\devplans\\tukod';
const RIG = 'W:\\Projects\\pyig-vast';

/** tukod's folders, with these other folders. */
async function openFolders(folders = [PLANS, RIG]) {
  let projectId = '';
  const mounted = await renderComponent(backend => {
    backend.addRepo(REPO);
    projectId = backend.addProject({name: 'tukod', path: REPO, folders}).id;
    return <FoldersScreen projectId={projectId} />;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Folders'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** The other folders as listed, top to bottom. */
const listed = () =>
  page
    .getByRole('list', {name: 'Other folders'})
    .getByRole('listitem')
    .elements()
    .map(item => item.textContent);
const field = () => page.getByRole('textbox', {name: 'Folder'});
const addButton = () => page.getByRole('button', {name: 'Add', exact: true});
const saves = (backend: FakeBackend) =>
  backend.calls
    .filter(call => call.path === 'projects.updateProject')
    .map(call => call.input);
/** The project goes while the page shows it, so the backend refuses what it saves. */
const projectGoes = (backend: FakeBackend) => backend.projects.splice(0);

describe('FoldersScreen', () => {
  it('shows nothing for a project that is gone', async () => {
    const {backend} = await renderComponent(() => (
      <FoldersScreen projectId="gone" />
    ));

    await expect
      .poll(() => backend.calls.map(call => call.path))
      .toEqual(['projects.getProject']);
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(document.body.textContent.trim()).toBe('');
  });

  it('counts the repo with the other folders in the window bar', async () => {
    await openFolders();

    await expect
      .element(page.getByRole('banner', {name: 'Window bar'}))
      .toHaveTextContent('Folders3· where Claude Code works');
  });

  it('ends Other folders with Add folder, which its editor takes the place of; the window bar adds nothing', async () => {
    await openFolders();
    const add = page.getByRole('button', {name: 'Add folder'});
    const others = page.getByRole('list', {name: 'Other folders'}).element();

    expect(
      page
        .getByRole('banner', {name: 'Window bar'})
        .getByRole('button')
        .elements(),
    ).toEqual([]);
    expect(add.elements()).toHaveLength(1);
    expect(add.element().getBoundingClientRect().top).toBe(
      others.getBoundingClientRect().bottom,
    );
    await add.click();

    await expect.element(field()).toHaveFocus();
    await expect.element(add).not.toBeInTheDocument();
    await userEvent.keyboard('{Escape}');
    await expect.element(add).toBeVisible();
  });

  it('opens the add editor in place of saying there are none', async () => {
    await openFolders([]);
    const none = page.getByText(
      'None yet. Claude Code works only in the repo.',
    );

    await expect.element(none).toBeVisible();
    await page.getByRole('button', {name: 'Add folder'}).click();

    await expect.element(none).not.toBeInTheDocument();
    await expect.element(field()).toHaveFocus();
    await expect
      .element(page.getByText('It goes last; drag it to change the order'))
      .toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(none).toBeVisible();
  });

  it('can’t add a folder until one is typed', async () => {
    await openFolders();

    await page.getByRole('button', {name: 'Add folder'}).click();
    await expect.element(addButton()).toBeDisabled();
    await field().fill('   ');
    await expect.element(addButton()).toBeDisabled();
    await field().fill('W:\\Projects\\docs');

    await expect.element(addButton()).toBeEnabled();
  });

  it('adds a folder typed, trimmed, at the end, and closes', async () => {
    const {backend, projectId} = await openFolders();

    await page.getByRole('button', {name: 'Add folder'}).click();
    await field().fill('  W:\\Projects\\docs ');
    await addButton().click();

    await expect.element(field()).not.toBeInTheDocument();
    await expect.poll(listed).toEqual([PLANS, RIG, 'W:\\Projects\\docs']);
    expect(saves(backend)).toEqual([
      {id: projectId, folders: [PLANS, RIG, 'W:\\Projects\\docs']},
    ]);
  });

  it('says at once why a folder chosen can’t be added, and clears it as you type', async () => {
    const {backend} = await openFolders();
    backend.picks.push('w:/projects/pyig-vast/');

    await page.getByRole('button', {name: 'Add folder'}).click();
    await page.getByRole('button', {name: 'Choose…'}).click();

    await expect.element(field()).toHaveValue('w:/projects/pyig-vast/');
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('It is one of the project’s folders already.');
    await field().click();
    await userEvent.keyboard('x');
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    expect(saves(backend)).toEqual([]);
  });

  it('takes a folder chosen that can be added, refusing nothing, and keeps it to add', async () => {
    const {backend, projectId} = await openFolders();
    backend.picks.push('W:\\Projects\\docs');

    await page.getByRole('button', {name: 'Add folder'}).click();
    await page.getByRole('button', {name: 'Choose…'}).click();

    await expect.element(field()).toHaveValue('W:\\Projects\\docs');
    await expect.element(field()).not.toBeInvalid();
    expect(saves(backend)).toEqual([]);
    await addButton().click();
    await expect.poll(listed).toEqual([PLANS, RIG, 'W:\\Projects\\docs']);
    expect(saves(backend)).toEqual([
      {id: projectId, folders: [PLANS, RIG, 'W:\\Projects\\docs']},
    ]);
  });

  it('keeps what was typed when the choosing is cancelled', async () => {
    const {backend} = await openFolders();
    backend.picks.push(null);

    await page.getByRole('button', {name: 'Add folder'}).click();
    await field().fill(RIG + '-old');
    await page.getByRole('button', {name: 'Choose…'}).click();
    await expect
      .poll(() => backend.calls.map(call => call.path))
      .toContain('dialogs.pickFolder');
    await new Promise(resolve => setTimeout(resolve, 50));

    await expect.element(field()).toHaveValue(RIG + '-old');
    await expect.element(addButton()).toBeEnabled();
  });

  it('says why the backend refused a folder added, and stays open', async () => {
    const {backend, projectId} = await openFolders();
    projectGoes(backend);

    await page.getByRole('button', {name: 'Add folder'}).click();
    await field().fill('W:\\Projects\\docs');
    await addButton().click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.element(field()).toBeInvalid();
    await expect.element(field()).toHaveValue('W:\\Projects\\docs');
  });

  it('puts the folders back in their order when a move is refused, saying why', async () => {
    const {backend, projectId} = await openFolders();
    projectGoes(backend);

    await page.getByRole('button', {name: `Move ${PLANS}`}).click();
    await userEvent.keyboard('{ArrowDown}');

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.poll(listed).toEqual([PLANS, RIG]);
    expect(saves(backend)).toEqual([{id: projectId, folders: [RIG, PLANS]}]);
  });

  it('keeps a folder whose removal is refused, saying why', async () => {
    const {backend, projectId} = await openFolders();
    projectGoes(backend);

    await page.getByRole('listitem').filter({hasText: RIG}).hover();
    await page.getByRole('button', {name: `Remove ${RIG}`}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`There is no project "${projectId}".`);
    await expect.poll(listed).toEqual([PLANS, RIG]);
  });

  it('moves a folder only with the up and down arrows, and not past either end', async () => {
    const {backend} = await openFolders();

    await page.getByRole('button', {name: `Move ${PLANS}`}).click();
    await userEvent.keyboard('{ArrowUp}{ArrowLeft}{ArrowRight}{Home}{End}');
    await page.getByRole('button', {name: `Move ${RIG}`}).click();
    await userEvent.keyboard('{ArrowDown}');
    await new Promise(resolve => setTimeout(resolve, 50));

    expect(saves(backend)).toEqual([]);
    expect(listed()).toEqual([PLANS, RIG]);
  });
});
