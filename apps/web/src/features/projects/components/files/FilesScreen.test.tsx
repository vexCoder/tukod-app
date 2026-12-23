import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {FilesScreen} from './FilesScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const KEY = 'W:\\work\\linkhq\\config\\key.json';
const MINE = 'C:\\Users\\you\\Downloads\\my-key.json';

/** linkhq's files, as `seed` leaves them. The project has config/key.json, and you have your own. */
async function openFiles(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    backend.disk.set(KEY, 'real');
    backend.disk.set(MINE, 'mine');
    await seed?.(backend, projectId);
    return <FilesScreen projectId={projectId} />;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Files'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** The key, with the version Test. */
async function withTest({api}: FakeBackend, projectId: string) {
  const file = await api.projects.files.addFile({
    projectId,
    path: 'config/key.json',
  });
  return api.projects.files.addVersion({
    fileId: file.id,
    name: 'Test',
    source: {upload: MINE},
  });
}

const button = (name: string) => page.getByRole('button', {name, exact: true});
const field = (name: string) => page.getByRole('textbox', {name, exact: true});
async function choose(of: string, action: string) {
  await button(`${of}'s actions`).click();
  await page.getByRole('menuitem', {name: action}).click();
}
/** Agrees to the question, and waits until it is gone. */
async function agree(title: string, name: string) {
  const question = page.getByRole('alertdialog', {name: title});
  await question.getByRole('button', {name}).click();
  await expect.element(question).not.toBeInTheDocument();
}

describe('FilesScreen', () => {
  it('says what files are for while there are none, and adds one chosen in the project', async () => {
    const {backend} = await openFiles();
    await expect.element(page.getByText('No files yet')).toBeVisible();
    backend.picks.push(KEY);

    await button('Add file').click();
    await button('Choose…').click();
    await expect.element(field('Path in the project')).toHaveValue(KEY);
    await button('Add').click();

    await expect.element(button('config/key.json, 1')).toBeVisible();
    await expect
      .element(page.getByText('the project’s own file, as it is now'))
      .toBeVisible();
    expect(
      backend.calls.find(c => c.path === 'dialogs.pickFile')?.input,
    ).toEqual({folder: 'W:\\work\\linkhq'});
  });

  it('adds a path with nothing there yet, and says why one is refused', async () => {
    const {backend} = await openFiles(withTest);
    backend.kept.add('package.json');
    await button('Add file').click();
    await field('Path in the project').fill('package.json');
    await button('Add').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        "Git doesn't ignore package.json, so another version of it would show as a change of the task. Add it to .gitignore first.",
      );

    await field('Path in the project').fill('certs/dev.pem');
    await button('Add').click();
    await expect.element(button('certs/dev.pem, 1')).toBeVisible();
    await expect
      .element(
        page.getByText(
          'the project has no file there now, so a task gets none',
        ),
      )
      .toBeVisible();
  });

  it('uploads a version under a name of its own', async () => {
    const {backend} = await openFiles(async (b, projectId) => {
      await b.api.projects.files.addFile({projectId, path: 'config/key.json'});
    });
    backend.picks.push(MINE);
    await button('Upload a version').click();
    await expect
      .element(page.getByText('A task with it has it as config/key.json'))
      .toBeVisible();
    await button('Choose…').click();
    await expect.element(field('File')).toHaveValue(MINE);
    await expect.element(button('Upload')).toBeDisabled();
    await field('Name').fill('Test');
    await button('Upload').click();

    await expect.element(button('Test')).toBeVisible();
    await expect.element(page.getByText('4 B')).toBeVisible();
    expect(backend.versions[0]).toMatchObject({name: 'Test', content: 'mine'});
  });

  it('opens a version to change its text, and Default only to read', async () => {
    const {backend} = await openFiles(withTest);
    await button('Default').click();
    await expect.element(page.getByText('real', {exact: true})).toBeVisible();
    await expect.element(button('Save')).not.toBeInTheDocument();

    await button('Test').click();
    await expect
      .element(page.getByText('real', {exact: true}))
      .not.toBeInTheDocument();
    await expect.element(field('What is in it')).toHaveValue('mine');
    await expect.element(button('Save')).toBeDisabled();
    await field('What is in it').fill('changed');
    await button('Save').click();

    await expect.element(field('What is in it')).not.toBeInTheDocument();
    expect(backend.versions[0]!.content).toBe('changed');
    await expect.element(page.getByText('7 B')).toBeVisible();
  });

  it('says only how large one that isn’t text is', async () => {
    await openFiles(async (b, projectId) => {
      b.disk.set(MINE, 'PK\0\0');
      await withTest(b, projectId);
    });
    await button('Test').click();
    await expect
      .element(
        page.getByText('It isn’t text, so there is nothing to show: 4 B.'),
      )
      .toBeVisible();
    await expect.element(field('What is in it')).not.toBeInTheDocument();
  });

  it('duplicates Default, renames, and replaces a version', async () => {
    const {backend} = await openFiles(withTest);
    await choose('Default', 'Duplicate…');
    await field('Name').fill('Copy');
    await button('Duplicate').click();
    await expect.element(button('Copy')).toBeVisible();
    expect(backend.versions[1]).toMatchObject({name: 'Copy', content: 'real'});

    await choose('Copy', 'Rename…');
    await field('Name').fill('Test');
    await button('Rename').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is already one called "Test".');
    await field('Name').fill('Staging');
    await button('Rename').click();
    await expect.element(button('Staging')).toBeVisible();

    backend.picks.push(MINE);
    await choose('Staging', 'Replace…');
    await expect.poll(() => backend.versions[1]!.content).toBe('mine');
  });

  it('removes a version, then the file, once you agree, unless a task has it', async () => {
    const {backend, projectId} = await openFiles(withTest);
    const {id: versionId, fileId} = backend.versions[0]!;
    await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
      files: [{fileId, versionId}],
    });
    await choose('Test', 'Remove…');
    await agree('Remove Test?', 'Remove version');
    await expect
      .element(page.getByText('LIN-1 has Test. Pick another there first.'))
      .toBeVisible();

    await backend.api.tasks.setFiles({
      id: backend.tasks[0]!.id,
      files: [{fileId, versionId: null}],
    });
    await choose('Test', 'Remove…');
    await agree('Remove Test?', 'Remove version');
    await expect.element(button('Test')).not.toBeInTheDocument();

    await choose('config/key.json', 'Remove…');
    await agree('Remove config/key.json?', 'Remove file');
    await expect.element(page.getByText('No files yet')).toBeVisible();
    expect(backend.files).toEqual([]);
  });
});
