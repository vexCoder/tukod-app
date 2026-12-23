import {beforeEach, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderAppAfter, withProject} from '@/testing/render-app';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const button = (name: string) => page.getByRole('button', {name, exact: true});
const field = (name: string) => page.getByRole('textbox', {name, exact: true});

it('goes from adding an env and a version of a file to a task that has them', async () => {
  const {backend} = await renderAppAfter(async b => {
    const {projectId} = withProject(b);
    b.ownEnv.set(projectId, [{path: '.env', text: 'DB_HOST=shared\n'}]);
    b.disk.set('W:\\test.key', 'test');
    return `/projects/${projectId}/tasks`;
  });

  await page.getByRole('link', {name: 'Env, 1'}).click();
  await button('Add env').click();
  await field('Name').fill('Local');
  await field('.env').fill('DB_HOST=localhost');
  await button('Add').click();
  await expect.element(page.getByRole('link', {name: 'Env, 2'})).toBeVisible();

  await page.getByRole('link', {name: 'Files'}).click();
  await button('Add file').click();
  await field('Path in the project').fill('app.key');
  await button('Add').click();
  await button('Upload a version').click();
  await field('File').fill('W:\\test.key');
  await field('Name').fill('Test');
  await button('Upload').click();
  await expect.element(button('Test')).toBeVisible();

  await button('New task').click();
  const dialog = page.getByRole('dialog', {name: 'New task'});
  await dialog.getByLabelText('Title').fill('Google auth');
  await dialog.getByRole('combobox', {name: 'Env'}).click();
  await page.getByRole('option', {name: 'Local'}).click();
  await dialog.getByRole('button', {name: 'Add task'}).click();
  await expect.element(dialog).not.toBeInTheDocument();

  const properties = page.getByRole('complementary', {name: 'Properties'});
  await expect
    .element(properties.getByRole('combobox', {name: 'Env'}))
    .toHaveTextContent('Local');
  await properties.getByRole('combobox', {name: 'app.key'}).click();
  await page.getByRole('option', {name: 'Test'}).click();
  await expect
    .element(
      properties
        .getByRole('region', {name: 'Files'})
        .getByText('set by you', {exact: true}),
    )
    .toBeVisible();
  expect(backend.tasks[0]).toMatchObject({
    envId: backend.envs[0]!.id,
    filePicks: [{versionId: backend.versions[0]!.id}],
  });
});

it('shows what the chat changes as it changes it, in an env that is open too', async () => {
  const {backend} = await renderAppAfter(async b => {
    const {projectId} = withProject(b);
    await b.api.projects.envs.addEnv({projectId, name: 'Local', text: 'A=1\n'});
    return `/projects/${projectId}/env`;
  });
  await button('Local').click();
  await expect.element(button('A')).toBeVisible();

  // As the chat's tools do: the change is made, then told.
  const [project] = backend.projects;
  const projectId = project!.id;
  await backend.api.projects.envs.saveEnv({
    id: backend.envs[0]!.id,
    files: [{path: '.env', text: 'A=1\nB=2\n'}],
  });
  await backend.api.projects.files.addFile({projectId, path: 'app.key'});
  backend.detailsChanged(projectId);

  await expect.element(button('B')).toBeVisible();
  await expect
    .element(page.getByRole('link', {name: 'Files, 1'}))
    .toBeVisible();
});
