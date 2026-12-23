import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {EnvScreen} from './EnvScreen';

beforeEach(async () => {
  await page.viewport(1440, 900);
});

const OWN = '# database\nDB_HOST=shared.example.com\nDB_PASS="s3cret"\n';

/** linkhq's envs: Default from `own`, and what `seed` adds. */
async function openEnv(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
  own = [{path: '.env', text: OWN}],
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    backend.ownEnv.set(projectId, own);
    await seed?.(backend, projectId);
    return <EnvScreen projectId={projectId} />;
  });
  await expect.element(page.getByRole('heading', {name: 'Env'})).toBeVisible();
  return {...mounted, projectId};
}

const withLocal = (backend: FakeBackend, projectId: string) =>
  backend.api.projects.envs.addEnv({
    projectId,
    name: 'Local',
    text: '# mine\nDB_HOST=localhost\nPORT=3000\n',
  });

const button = (name: string) => page.getByRole('button', {name, exact: true});
const band = (name: string) =>
  page.getByRole('button', {name: new RegExp(`^${name}(,|$)`)});
const field = (name: string) => page.getByRole('textbox', {name, exact: true});
/** Picks something from an env's menu. */
async function choose(env: string, action: string) {
  await button(`${env}'s actions`).click();
  await page.getByRole('menuitem', {name: action}).click();
}

describe('EnvScreen', () => {
  it('lists Default first, then the ones added by name, all shut, reading none of them', async () => {
    const {backend} = await openEnv(async (b, projectId) => {
      await b.api.projects.envs.addEnv({projectId, name: 'Staging'});
      await withLocal(b, projectId);
    });

    const bands = page
      .getByRole('button', {expanded: false})
      .elements()
      .filter(e => !e.hasAttribute('aria-haspopup'))
      .map(e => e.textContent);
    expect(bands).toEqual([
      "Default· the project's own .env, changed in its folder",
      'Local',
      'Staging',
    ]);
    expect(
      backend.calls.filter(c => c.path === 'projects.envs.readEnv'),
    ).toEqual([]);
  });

  it('shows Default’s lines to read only, each value hidden until its eye is clicked', async () => {
    await openEnv();
    await band('Default').click();

    await expect.element(page.getByText('DB_HOST')).toBeVisible();
    expect(document.body.textContent).not.toContain('shared.example.com');
    expect(document.body.textContent).not.toContain('s3cret');
    await button('Show DB_PASS').click();

    await expect.element(page.getByText('s3cret', {exact: true})).toBeVisible();
    expect(document.body.textContent).not.toContain('shared.example.com');
    await button('Hide DB_PASS').click();
    await expect.element(page.getByText('s3cret')).not.toBeInTheDocument();
    await expect.element(button('Add a line')).not.toBeInTheDocument();
    await expect.element(button('Remove DB_HOST')).not.toBeInTheDocument();
  });

  it('says when the project has no .env', async () => {
    await openEnv(undefined, []);
    await band('Default').click();
    await expect
      .element(page.getByText('The project has no .env that git ignores.'))
      .toBeVisible();
  });

  it('changes, adds and removes lines, leaving the rest of the file as it was', async () => {
    const {backend} = await openEnv(withLocal);
    const text = () => backend.envs[0]!.files[0]!.text;
    await band('Local').click();

    await button('DB_HOST').click();
    await field('Value').fill('127.0.0.1');
    await button('Save').click();
    await expect.element(field('Value')).not.toBeInTheDocument();
    expect(text()).toBe('# mine\nDB_HOST=127.0.0.1\nPORT=3000\n');

    await button('Add a line').click();
    await field('Name').fill('API_KEY');
    await field('Value').fill('a #b');
    await button('Add').click();
    await expect.element(button('API_KEY')).toBeVisible();
    expect(text()).toBe(
      '# mine\nDB_HOST=127.0.0.1\nPORT=3000\nAPI_KEY="a #b"\n',
    );

    await button('PORT').hover();
    await button('Remove PORT').click();
    await expect.element(button('PORT')).not.toBeInTheDocument();
    expect(text()).toBe('# mine\nDB_HOST=127.0.0.1\nAPI_KEY="a #b"\n');
  });

  it('never shows the next line’s value when one shown is removed', async () => {
    await openEnv(withLocal);
    await band('Local').click();
    await button('Show DB_HOST').click();
    await expect.element(page.getByText('localhost')).toBeVisible();

    await button('Remove DB_HOST').click();

    await expect.element(button('DB_HOST')).not.toBeInTheDocument();
    await expect.element(button('Show PORT')).toBeVisible();
    await expect.element(page.getByText('3000')).not.toBeInTheDocument();
  });

  it('refuses a name a .env can’t have, and one that is there', async () => {
    await openEnv(withLocal);
    await band('Local').click();
    await button('Add a line').click();

    await field('Name').fill('MY KEY');
    await button('Add').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Use letters, digits and _, like DB_HOST.');
    await field('Name').fill('PORT');
    await button('Add').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is already a PORT.');
  });

  it('adds one with a whole .env pasted in', async () => {
    const {backend} = await openEnv();
    await button('Add env').click();
    await expect.element(button('Add')).toBeDisabled();
    await field('Name').fill('Local');
    await field('.env').fill('A=1\nB=2');
    await button('Add').click();

    await expect.element(band('Local')).toBeVisible();
    expect(backend.envs[0]!.files).toEqual([{path: '.env', text: 'A=1\nB=2'}]);
  });

  it('duplicates Default, and renames the copy; a name taken is refused', async () => {
    const {backend} = await openEnv(withLocal);
    await choose('Default', 'Duplicate…');
    await expect
      .element(page.getByText('Starts as a copy of Default'))
      .toBeVisible();
    await field('Name').fill('local');
    await button('Duplicate').click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is already one called "Local".');
    await field('Name').fill('Copy');
    await button('Duplicate').click();
    await expect.element(band('Copy')).toBeVisible();
    expect(backend.envs[1]!.files).toEqual([{path: '.env', text: OWN}]);

    await choose('Copy', 'Rename…');
    await expect.element(field('Name')).toHaveValue('Copy');
    await field('Name').fill('Docker');
    await button('Rename').click();
    await expect.element(band('Docker')).toBeVisible();
    await expect.element(band('Copy')).not.toBeInTheDocument();
  });

  it('removes one once you agree, and says which task has it if one does', async () => {
    const {backend, projectId} = await openEnv(withLocal);
    await backend.api.tasks.createTask({
      projectId,
      title: 'Google auth',
      type: 'feat',
      envId: backend.envs[0]!.id,
    });
    const remove = async () => {
      await choose('Local', 'Remove…');
      const question = page.getByRole('alertdialog', {name: 'Remove Local?'});
      await question.getByRole('button', {name: 'Remove env'}).click();
      await expect.element(question).not.toBeInTheDocument();
    };

    await remove();
    await expect
      .element(page.getByText('LIN-1 has Local. Pick another there first.'))
      .toBeVisible();
    expect(backend.envs).toHaveLength(1);

    await backend.api.tasks.setFiles({id: backend.tasks[0]!.id, envId: null});
    await remove();
    await expect.element(band('Local')).not.toBeInTheDocument();
    expect(backend.envs).toHaveLength(0);
  });

  it('has a part for each .env file, and can take in one only the project has', async () => {
    const {backend} = await openEnv(withLocal, [
      {path: '.env', text: 'A=1\n'},
      {path: 'api/.env', text: 'PORT=1\n'},
    ]);
    await band('Default').click();
    const part = (name: string) =>
      page.getByRole('region', {name, exact: true});
    await expect.element(part('api/.env').getByText('PORT')).toBeVisible();
    await band('Default').click();

    await band('Local').click();
    await button('Add api/.env, as the project has one there too').click();
    await expect.element(part('api/.env')).toBeVisible();
    expect(backend.envs[0]!.files.map(f => f.path)).toEqual([
      '.env',
      'api/.env',
    ]);

    await button('Leave api/.env out of Local').click();
    await expect.element(part('api/.env')).not.toBeInTheDocument();
    expect(backend.envs[0]!.files.map(f => f.path)).toEqual(['.env']);
  });
});
