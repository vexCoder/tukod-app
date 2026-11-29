import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, rmSync} from 'node:fs';
import {createRequire} from 'node:module';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';

const desktop = join(import.meta.dirname, '..', '..');
const electronPath = createRequire(import.meta.url)('electron') as string;

let dir: string;
let app: ElectronApplication | null = null;

/** Runs git in `folder` to set a repo up, the way a person would. */
function run(folder: string, ...args: string[]): void {
  execFileSync(
    'git',
    [
      '-C',
      folder,
      '-c',
      'user.name=Test',
      '-c',
      'user.email=test@example.com',
      ...args,
    ],
    {stdio: 'pipe'},
  );
}

/** A repo with one commit on `main` and a `dev` branch. */
function repo(name: string): string {
  const folder = join(dir, name);
  run(dir, 'init', '--quiet', '--initial-branch', 'main', folder);
  run(folder, 'commit', '--quiet', '--allow-empty', '-m', 'start');
  run(folder, 'branch', 'dev');
  return folder;
}

/** Starts the built app with its data in the test's folder. */
async function launch(): Promise<Page> {
  // The built renderer, never a dev server.
  const env = Object.fromEntries(
    Object.entries({...process.env, TUKOD_DATA_DIR: join(dir, 'data')}).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'TUKOD_DEV_SERVER_URL',
    ),
  );
  app = await electron.launch({
    executablePath: electronPath,
    args: [desktop],
    env,
  });
  return app.firstWindow();
}

/** Makes the folder picker answer with `folder` instead of opening. */
async function pickFolder(folder: string): Promise<void> {
  await app!.evaluate(({dialog}, picked) => {
    dialog.showOpenDialog = () =>
      Promise.resolve({canceled: false, filePaths: [picked]});
  }, folder);
}

async function quit(): Promise<void> {
  await app?.close();
  app = null;
}

test.beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'tukod-e2e-'));
});

test.afterEach(async () => {
  await quit();
  rmSync(dir, {recursive: true, force: true});
});

test('adds an existing repo with another folder, and still has them after a restart', async () => {
  const folder = repo('linkhq');
  const docs = join(dir, 'docs');
  let page = await launch();
  await expect(page.getByText('No projects yet.')).toBeVisible();

  await pickFolder(folder);
  await page.getByRole('button', {name: 'Add existing repo'}).click();
  const form = page.getByRole('form', {name: 'Add project'});
  await expect(form.getByLabel('Name')).toHaveValue('linkhq');
  await expect(form.getByLabel('Base branch')).toHaveValue('dev');
  await pickFolder(docs);
  await form.getByRole('button', {name: 'Add folder'}).click();
  await expect(
    form.getByRole('list', {name: 'Other folders'}).getByRole('listitem'),
  ).toContainText([docs]);
  await form.getByRole('button', {name: 'Add', exact: true}).click();

  const projects = page.getByRole('list', {name: 'Projects'});
  await expect(projects.getByRole('listitem')).toHaveText([
    `linkhq${folder}from dev`,
  ]);

  await quit();
  page = await launch();
  await expect(
    page.getByRole('list', {name: 'Projects'}).getByRole('listitem'),
  ).toHaveText([`linkhq${folder}from dev`]);
  await page.getByRole('button', {name: 'linkhq'}).click();
  const folders = page
    .getByRole('region', {name: 'Folders'})
    .getByRole('listitem');
  await expect(folders).toHaveCount(2);
  await expect(folders.nth(1)).toContainText(docs);

  // Back to the list of projects.
  await page.getByRole('button', {name: '← Projects'}).click();
  await expect(
    page.getByRole('list', {name: 'Projects'}).getByRole('listitem'),
  ).toHaveText([`linkhq${folder}from dev`]);
});

test('creates a new project as a git repo', async () => {
  const folder = join(dir, 'pixel-tool');
  const page = await launch();

  await pickFolder(folder);
  await page.getByRole('button', {name: 'New project'}).click();
  const form = page.getByRole('form', {name: 'New project'});
  await expect(form.getByLabel('Name')).toHaveValue('pixel-tool');
  await form.getByLabel('Base branch').fill('dev');
  await form.getByRole('button', {name: 'Create'}).click();

  await expect(
    page.getByRole('list', {name: 'Projects'}).getByRole('listitem'),
  ).toHaveText([`pixel-tool${folder}from dev`]);
  expect(existsSync(join(folder, '.git'))).toBe(true);
});

test('says why a folder in no repo cannot be added', async () => {
  const page = await launch();

  await pickFolder(dir);
  await page.getByRole('button', {name: 'Add existing repo'}).click();

  await expect(page.getByRole('alert')).toHaveText(
    `${dir} is not in a git repo.`,
  );
  await expect(page.getByText('No projects yet.')).toBeVisible();
});

/** Adds the repo at `folder` from the projects list, then opens it. */
async function addAndOpen(page: Page, folder: string): Promise<void> {
  await pickFolder(folder);
  await page.getByRole('button', {name: 'Add existing repo'}).click();
  await page
    .getByRole('form', {name: 'Add project'})
    .getByRole('button', {name: 'Add', exact: true})
    .click();
  await page.getByRole('button', {name: 'linkhq'}).click();
}

test("keeps a project's facts, rules among them, and tags, through a restart", async () => {
  const folder = repo('linkhq');
  let page = await launch();
  await addAndOpen(page, folder);

  const tagForm = page.getByRole('form', {name: 'Add tag'});
  await tagForm.getByLabel('Name').fill('db');
  await tagForm.getByRole('button', {name: 'Add'}).click();

  const facts = page.getByRole('region', {name: 'Facts'});
  const factForm = page.getByRole('form', {name: 'Add fact'});
  await factForm.getByLabel('Key').fill('rule.no-xero');
  await factForm.getByLabel('Label').fill('Never call Xero');
  await factForm.getByLabel('Value').fill('It is production');
  await factForm.getByRole('button', {name: 'Add'}).click();
  // The form empties once the fact is saved; wait for that before the next.
  await expect(facts.getByRole('listitem')).toHaveCount(1);

  await factForm.getByLabel('Key').fill('folder.infra-db');
  await factForm.getByLabel('Label').fill('libs/infra-db/');
  await factForm.getByLabel('Value').fill('the database');
  await factForm.getByLabel('db').check();
  await factForm.getByRole('button', {name: 'Add'}).click();

  const shows = async (screen: Page) => {
    const shown = screen.getByRole('region', {name: 'Facts'});
    await expect(shown.getByRole('listitem')).toHaveCount(2);
    const rule = shown.getByRole('list', {name: 'rule'}).getByRole('listitem');
    await expect(rule).toHaveCount(1);
    await expect(rule).toContainText('Never call Xero');
    await expect(rule).toContainText('It is production');
    await expect(rule.locator('.tags')).toHaveText('');
    const fact = shown
      .getByRole('list', {name: 'folder'})
      .getByRole('listitem');
    await expect(fact).toHaveCount(1);
    await expect(fact).toContainText('libs/infra-db/');
    await expect(fact).toContainText('the database');
    await expect(fact.locator('.tags')).toHaveText('db');
    const tag = screen
      .getByRole('region', {name: 'Tags'})
      .getByRole('listitem');
    await expect(tag.locator('strong')).toHaveText(['db']);
  };
  await shows(page);

  await quit();
  page = await launch();
  await page.getByRole('button', {name: 'linkhq'}).click();
  await shows(page);
});

test('says why a tag is refused, and takes a removed tag off its facts', async () => {
  const folder = repo('linkhq');
  const page = await launch();
  await addAndOpen(page, folder);

  const tagForm = page.getByRole('form', {name: 'Add tag'});
  await tagForm.getByLabel('Name').fill('db');
  await tagForm.getByRole('button', {name: 'Add'}).click();
  const factForm = page.getByRole('form', {name: 'Add fact'});
  await factForm.getByLabel('Key').fill('folder.infra-db');
  await factForm.getByLabel('Label').fill('libs/infra-db/');
  await factForm.getByLabel('db').check();
  await factForm.getByRole('button', {name: 'Add'}).click();

  await tagForm.getByLabel('Name').fill('db');
  await tagForm.getByRole('button', {name: 'Add'}).click();
  await expect(page.getByRole('alert')).toHaveText(
    'The project already has a tag "db".',
  );

  await page
    .getByRole('region', {name: 'Tags'})
    .getByRole('button', {name: 'Remove'})
    .click();
  const fact = page.getByRole('region', {name: 'Facts'}).getByRole('listitem');
  await expect(fact.locator('.tags')).toHaveText('');
  await expect(
    page.getByRole('region', {name: 'Tags'}).getByRole('listitem'),
  ).toHaveCount(0);
});
