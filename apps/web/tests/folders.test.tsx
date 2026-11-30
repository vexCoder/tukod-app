import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {renderAppAfter} from '@/testing/render-app';

// The design's window: wide enough for a folder's path and its line.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const REPO = 'W:\\Projects\\ts\\tukod';
const PLANS = 'W:\\Projects\\devplans\\tukod';
const RIG = 'W:\\Projects\\pyig-vast';
const NOTES = 'C:\\Users\\Ivan\\notes\\tukod';

/** tukod, with three other folders, on its Folders page. */
async function openFolders(folders = [PLANS, RIG, NOTES]) {
  let projectId = '';
  const app = await renderAppAfter(async backend => {
    backend.addRepo(REPO);
    projectId = backend.addProject({name: 'tukod', path: REPO, folders}).id;
    return `/projects/${projectId}/folders`;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Folders'}))
    .toBeVisible();
  return {...app, projectId};
}

const others = () => page.getByRole('list', {name: 'Other folders'});
/** The other folders as listed, top to bottom. */
const listed = () =>
  others()
    .getByRole('listitem')
    .elements()
    .map(item => item.textContent);

describe('the folders page', () => {
  it('shows the repo’s own folder first, with its base branch, then the other folders in their order', async () => {
    await openFolders();

    await expect
      .element(page.getByText('· where Claude Code works'))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Repo, 1'}))
      .toBeVisible();
    await expect.element(page.getByText(REPO, {exact: true})).toBeVisible();
    await expect
      .element(
        page.getByText(
          'Claude Code starts here; each task gets a worktree from dev',
        ),
      )
      .toBeVisible();
    await expect
      .element(
        page.getByRole('button', {
          name: 'Other folders, 3, in this order; tukod only hands them over',
        }),
      )
      .toBeVisible();
    expect(listed()).toEqual([PLANS, RIG, NOTES]);
  });

  it('adds a folder chosen with Choose… at the end', async () => {
    const {backend} = await openFolders();
    backend.picks.push('W:\\Projects\\shared\\auth-notes');

    await page.getByRole('button', {name: 'Add folder'}).click();
    await expect
      .element(page.getByText('It goes last; drag it to change the order'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Choose…'}).click();
    await expect
      .element(page.getByLabelText('Folder'))
      .toHaveValue('W:\\Projects\\shared\\auth-notes');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect.element(page.getByLabelText('Folder')).not.toBeInTheDocument();
    await expect
      .poll(listed)
      .toEqual([PLANS, RIG, NOTES, 'W:\\Projects\\shared\\auth-notes']);
    expect(backend.projects[0]!.folders).toEqual([
      PLANS,
      RIG,
      NOTES,
      'W:\\Projects\\shared\\auth-notes',
    ]);
  });

  it('adds a folder typed in, and keeps the field as it was when the choosing is cancelled', async () => {
    const {backend} = await openFolders([]);
    backend.picks.push(null);

    await expect
      .element(page.getByText('None yet. Claude Code works only in the repo.'))
      .toBeVisible();
    await page.getByRole('button', {name: 'Add folder'}).click();
    await page.getByLabelText('Folder').fill('W:\\Projects\\docs');
    await page.getByRole('button', {name: 'Choose…'}).click();
    await expect
      .element(page.getByLabelText('Folder'))
      .toHaveValue('W:\\Projects\\docs');
    await page.getByLabelText('Folder').click();
    await userEvent.keyboard('{Enter}');

    await expect.poll(listed).toEqual(['W:\\Projects\\docs']);
    expect(backend.projects[0]!.folders).toEqual(['W:\\Projects\\docs']);
  });

  it('won’t add the repo’s own folder, or one it has already, saying why', async () => {
    const {backend} = await openFolders();

    await page.getByRole('button', {name: 'Add folder'}).click();
    await page.getByLabelText('Folder').fill('w:/projects/ts/tukod/');
    await page.getByRole('button', {name: 'Add', exact: true}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        'That is the project’s own folder; Claude Code starts there.',
      );
    await page.getByLabelText('Folder').fill(RIG);
    await page.getByRole('button', {name: 'Add', exact: true}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('It is one of the project’s folders already.');

    expect(backend.calls.map(c => c.path)).not.toContain(
      'projects.updateProject',
    );
    expect(backend.projects[0]!.folders).toEqual([PLANS, RIG, NOTES]);
  });

  it('removes a folder, keeping the order of the rest', async () => {
    const {backend} = await openFolders();

    await page.getByRole('listitem').filter({hasText: RIG}).hover();
    await page.getByRole('button', {name: `Remove ${RIG}`}).click();

    await expect.poll(listed).toEqual([PLANS, NOTES]);
    expect(backend.projects[0]!.folders).toEqual([PLANS, NOTES]);
    await expect
      .element(page.getByRole('button', {name: /^Other folders, 2,/}))
      .toBeVisible();
  });

  it('moves a folder with the arrow keys on its handle, keeping the handle focused', async () => {
    const {backend} = await openFolders();
    const handle = page.getByRole('button', {name: `Move ${NOTES}`});

    await handle.click();
    await userEvent.keyboard('{ArrowUp}');
    await expect.poll(listed).toEqual([PLANS, NOTES, RIG]);
    await expect.element(handle).toHaveFocus();
    await userEvent.keyboard('{ArrowUp}');
    await expect.poll(listed).toEqual([NOTES, PLANS, RIG]);
    // At the top, up moves it nowhere.
    await userEvent.keyboard('{ArrowUp}');
    expect(backend.projects[0]!.folders).toEqual([NOTES, PLANS, RIG]);
    await userEvent.keyboard('{ArrowDown}');
    await expect.poll(listed).toEqual([PLANS, NOTES, RIG]);
    await expect.element(handle).toHaveFocus();

    expect(backend.projects[0]!.folders).toEqual([PLANS, NOTES, RIG]);
    expect(
      backend.calls
        .filter(c => c.path === 'projects.updateProject')
        .map(c => (c.input as {folders: string[]}).folders),
    ).toEqual([
      [PLANS, NOTES, RIG],
      [NOTES, PLANS, RIG],
      [PLANS, NOTES, RIG],
    ]);
  });

  it('moves a folder by dragging its handle onto another’s place', async () => {
    const {backend} = await openFolders();

    await userEvent.dragAndDrop(
      page.getByRole('button', {name: `Move ${PLANS}`}),
      page.getByRole('button', {name: `Move ${RIG}`}),
      {steps: 12},
    );

    await expect.poll(listed).toEqual([RIG, PLANS, NOTES]);
    await expect
      .poll(() => backend.projects[0]!.folders)
      .toEqual([RIG, PLANS, NOTES]);
  });
});
