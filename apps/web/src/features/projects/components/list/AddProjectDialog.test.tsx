import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useDialogs} from '@/stores/dialogs';
import {AddProjectDialog} from './AddProjectDialog';

// The design's window, which the dialog fits in whole.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

const dialog = () => page.getByRole('dialog', {name: 'Add project'});
const field = (name: string) => dialog().getByLabelText(name, {exact: true});
const addButton = () => dialog().getByRole('button', {name: 'Add project'});
const callsTo = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** The dialog, open, over a backend `seed` fills. */
async function openDialog(seed?: (backend: FakeBackend) => void) {
  return renderComponent(backend => {
    seed?.(backend);
    useDialogs.getState().openAddProject();
    return <AddProjectDialog />;
  });
}

describe('AddProjectDialog', () => {
  it('shows nothing until it is opened', async () => {
    await renderComponent(() => <AddProjectDialog />);

    expect(page.getByRole('dialog').elements()).toEqual([]);
    useDialogs.getState().openAddProject();
    await expect.element(dialog()).toBeVisible();
  });

  it('can’t add a project until it has a folder, a name and a base branch', async () => {
    await openDialog();

    await expect.element(addButton()).toBeDisabled();
    await field('Folder').fill('W:\\work\\linkhq');
    await expect.element(addButton()).toBeDisabled();
    await field('Name').fill('linkhq');
    await expect.element(addButton()).toBeDisabled();
    await field('Base branch').fill('  ');
    await expect.element(addButton()).toBeDisabled();
    await field('Base branch').fill('dev');
    await expect.element(addButton()).toBeEnabled();
    await field('Name').fill(' ');
    await expect.element(addButton()).toBeDisabled();
  });

  it('says what its tasks are called once it has a name, from the key typed, in capitals', async () => {
    await openDialog();

    await field('Name').fill('pixel tool');
    await expect
      .element(dialog().getByText('Its tasks are PIX-1, PIX-2…'))
      .toBeVisible();
    await expect.element(field('Key')).toHaveAttribute('placeholder', 'PIX');
    await field('Key').fill('px');
    await expect.element(field('Key')).toHaveValue('PX');
    await expect
      .element(dialog().getByText('Its tasks are PX-1, PX-2…'))
      .toBeVisible();
  });

  it('says what the base branch is for, and where each task branches from once given', async () => {
    await openDialog();

    await expect
      .element(dialog().getByText('The branch each task branches from.'))
      .toBeVisible();
    await field('Base branch').fill(' release ');
    await expect
      .element(
        dialog().getByText(
          'Each task branches from release into its own worktree.',
        ),
      )
      .toBeVisible();
  });

  it('takes the repo’s root for a folder inside it, its name, and main when it has no dev', async () => {
    const {backend} = await openDialog(b =>
      b.addRepo('W:\\work\\linkhq', ['feature', 'main']),
    );
    backend.picks.push('W:\\work\\linkhq\\src\\api');

    await dialog().getByRole('button', {name: 'Choose…'}).click();

    await expect.element(field('Folder')).toHaveValue('W:\\work\\linkhq');
    await expect.element(field('Name')).toHaveValue('linkhq');
    await expect.element(field('Base branch')).toHaveValue('main');
    expect(callsTo(backend, 'projects.inspectFolder')).toEqual([
      {folder: 'W:\\work\\linkhq\\src\\api'},
    ]);
  });

  it('leaves the draft as it was when the folder picker is cancelled', async () => {
    const {backend} = await openDialog();
    backend.picks.push(null);
    await field('Name').fill('linkhq');

    await dialog().getByRole('button', {name: 'Choose…'}).click();

    await expect.poll(() => backend.picks).toEqual([]);
    await expect.element(field('Folder')).toHaveValue('');
    await expect.element(field('Name')).toHaveValue('linkhq');
    expect(callsTo(backend, 'projects.inspectFolder')).toEqual([]);
  });

  it('starts a new project on main, keeping a name already typed when its folder is chosen', async () => {
    const {backend} = await openDialog();
    backend.picks.push('W:\\work\\pixel-tool');

    await dialog().getByRole('radio', {name: 'New project'}).click();
    await expect.element(field('Base branch')).toHaveValue('main');
    await expect
      .element(field('Folder'))
      .toHaveAttribute('placeholder', 'A folder that isn’t a repo yet');
    await field('Name').fill('Pixel');
    await dialog().getByRole('button', {name: 'Choose…'}).click();

    await expect.element(field('Folder')).toHaveValue('W:\\work\\pixel-tool');
    await expect.element(field('Name')).toHaveValue('Pixel');
    expect(callsTo(backend, 'projects.inspectFolder')).toEqual([]);
  });

  it('starts over when the kind changes', async () => {
    await openDialog();
    await field('Folder').fill('W:\\work\\linkhq');
    await field('Name').fill('linkhq');

    await dialog().getByRole('radio', {name: 'New project'}).click();
    await expect.element(field('Folder')).toHaveValue('');
    await expect.element(field('Name')).toHaveValue('');
    await dialog().getByRole('radio', {name: 'Existing repo'}).click();

    await expect.element(field('Base branch')).toHaveValue('');
    await expect
      .element(field('Folder'))
      .toHaveAttribute('placeholder', 'A folder in a git repo');
  });

  it('lists each other folder once, and takes one off with its ×', async () => {
    const {backend} = await openDialog();
    backend.picks.push('W:\\docs\\linkhq', 'W:\\docs\\linkhq', 'W:\\assets');
    const add = dialog().getByRole('button', {name: 'Add folder'});
    const list = dialog().getByRole('list', {name: 'Other folders'});

    expect(list.elements()).toEqual([]);
    await add.click();
    await add.click();
    await add.click();
    await expect
      .poll(() =>
        list
          .getByRole('listitem')
          .elements()
          .map(i => i.textContent),
      )
      .toEqual(['W:\\docs\\linkhq', 'W:\\assets']);
    await dialog()
      .getByRole('button', {name: 'Remove W:\\docs\\linkhq'})
      .click();

    await expect
      .poll(() =>
        list
          .getByRole('listitem')
          .elements()
          .map(i => i.textContent),
      )
      .toEqual(['W:\\assets']);
  });

  it('adds an existing repo with what was typed, then closes and opens it', async () => {
    const {backend, history} = await openDialog(b =>
      b.addRepo('W:\\work\\linkhq', ['main', 'dev']),
    );
    backend.picks.push('W:\\work\\linkhq');
    await dialog().getByRole('button', {name: 'Choose…'}).click();
    await expect.element(field('Base branch')).toHaveValue('dev');
    await field('Key').fill(' lhq ');

    await addButton().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(useDialogs.getState().addProject).toBe(false);
    expect(callsTo(backend, 'projects.addProject')).toEqual([
      {
        folder: 'W:\\work\\linkhq',
        baseBranch: 'dev',
        name: 'linkhq',
        key: 'LHQ',
        folders: [],
      },
    ]);
    await expect
      .poll(() => history.location.pathname)
      .toBe(`/projects/${backend.projects[0]!.id}`);
  });

  it('sends no key when none is typed, and makes a new repo for a new project', async () => {
    const {backend} = await openDialog();
    await dialog().getByRole('radio', {name: 'New project'}).click();
    await field('Folder').fill('W:\\work\\pixel-tool');
    await field('Name').fill('pixel-tool');
    await field('Base branch').fill(' dev ');

    await addButton().click();

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(callsTo(backend, 'projects.createProject')).toEqual([
      {
        folder: 'W:\\work\\pixel-tool',
        baseBranch: 'dev',
        name: 'pixel-tool',
        folders: [],
      },
    ]);
    expect(callsTo(backend, 'projects.addProject')).toEqual([]);
  });

  it('says why the project was refused under its folder, and stays open', async () => {
    const {backend, history} = await openDialog(b => withProject(b));
    await dialog().getByRole('radio', {name: 'New project'}).click();
    await field('Folder').fill('W:\\work\\linkhq');
    await field('Name').fill('linkhq again');

    await addButton().click();

    await expect
      .element(dialog().getByRole('alert'))
      .toHaveTextContent(
        'W:\\work\\linkhq is already in a git repo. Add it instead.',
      );
    await expect.element(field('Folder')).toBeInvalid();
    expect(backend.projects).toHaveLength(1);
    expect(history.location.pathname).toBe('/');
  });

  it('closes with Esc, adding nothing', async () => {
    const {backend} = await openDialog();
    await field('Name').fill('linkhq');

    await userEvent.keyboard('{Escape}');

    await expect.element(dialog()).not.toBeInTheDocument();
    expect(useDialogs.getState().addProject).toBe(false);
    expect(backend.calls).toEqual([]);
  });
});
