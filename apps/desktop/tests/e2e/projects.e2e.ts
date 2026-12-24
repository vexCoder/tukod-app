import {execFileSync} from 'node:child_process';
import {existsSync, mkdtempSync, readdirSync, rmSync} from 'node:fs';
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
/** The packaged app's exe, to test that in place of the built app. */
const packaged = process.env['TUKOD_PACKAGED_APP'];
/** What starts the app: its program, and what that is given. */
const starts = packaged
  ? {executablePath: packaged, args: []}
  : {executablePath: electronPath, args: [desktop]};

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

/** What the app runs with: its data in the test's folder, and the built renderer, never a dev server. */
const appEnv = () =>
  Object.fromEntries(
    Object.entries({...process.env, TUKOD_DATA_DIR: join(dir, 'data')}).filter(
      (entry): entry is [string, string] =>
        entry[1] !== undefined && entry[0] !== 'TUKOD_DEV_SERVER_URL',
    ),
  );

/** Starts the built app. */
async function launch(): Promise<Page> {
  app = await electron.launch({...starts, env: appEnv()});
  const page = await app.firstWindow();
  // The design's window, so every page has room for what it shows.
  await page.setViewportSize({width: 1440, height: 900});
  return page;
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

/** The Add project dialog. */
const addDialog = (page: Page) =>
  page.getByRole('dialog', {name: 'Add project'});

/** Adds the repo at `folder` with Add project, and opens it. */
async function addRepo(page: Page, folder: string): Promise<void> {
  await pickFolder(folder);
  await page.getByRole('button', {name: 'Add project'}).first().click();
  await addDialog(page).getByRole('button', {name: 'Choose…'}).click();
  await expect(addDialog(page).getByLabel('Name')).not.toHaveValue('');
  await addDialog(page).getByRole('button', {name: 'Add project'}).click();
  await expect(addDialog(page)).toBeHidden();
}

/** The open project's page named `name`, from its sidebar. */
async function openPage(page: Page, name: string): Promise<void> {
  // A page with a count, like Board, is named with it: `Board, 1`.
  await page
    .getByRole('navigation', {name: /pages$/})
    .getByRole('link', {name: new RegExp(`^${name}(, \\d+)?$`)})
    .click();
  await expect(page.getByRole('heading', {name, exact: true})).toBeVisible();
}

/**
 * Adds a fact, maybe with a label: from the empty page's button for the first,
 * then from the row that ends Rules. The key typed says its section.
 */
async function addFact(
  page: Page,
  fact: {name: string; key: string; value: string; label?: string},
): Promise<void> {
  await page
    .getByRole('button', {name: /^Add (fact|rule)$/})
    .first()
    .click();
  await page.getByLabel('Name', {exact: true}).fill(fact.name);
  await page.getByLabel('Key').fill(fact.key);
  await page.getByLabel('Value').fill(fact.value);
  if (fact.label) {
    await page.getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: fact.label}).click();
    await page.getByLabel('Name', {exact: true}).click();
  }
  await page.getByRole('button', {name: 'Add', exact: true}).click();
  await expect(page.getByLabel('Name', {exact: true})).toBeHidden();
}

/** Adds a label from the row that ends the Labels page's list. */
async function addLabel(page: Page, name: string): Promise<void> {
  await page.getByRole('button', {name: 'Add label'}).click();
  await page.getByRole('textbox', {name: 'Name'}).fill(name);
  await page.getByRole('button', {name: 'Add', exact: true}).click();
}

test('adds an existing repo with another folder, and opens at it again after a restart', async () => {
  const folder = repo('linkhq');
  const docs = join(dir, 'docs');
  let page = await launch();
  await expect(
    page.getByRole('heading', {name: 'Add your first project'}),
  ).toBeVisible();

  await pickFolder(folder);
  await page.getByRole('button', {name: 'Add project'}).first().click();
  const dialog = addDialog(page);
  await dialog.getByRole('button', {name: 'Choose…'}).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('linkhq');
  // No base branch to set: the agent picks where each task starts.
  await expect(dialog.getByLabel('Base branch')).toHaveCount(0);
  await expect(dialog.getByText('Its tasks are LIN-1, LIN-2…')).toBeVisible();
  await pickFolder(docs);
  await dialog.getByRole('button', {name: 'Add folder'}).click();
  await expect(
    dialog.getByRole('list', {name: 'Other folders'}).getByRole('listitem'),
  ).toContainText([docs]);
  await dialog.getByRole('button', {name: 'Add project'}).click();

  await expect(
    page
      .getByRole('navigation', {name: 'Projects'})
      .getByRole('link', {name: 'linkhq'}),
  ).toBeVisible();
  await expect(
    page.getByRole('navigation', {name: 'linkhq pages'}),
  ).toBeVisible();

  await quit();
  page = await launch();
  await expect(
    page.getByRole('navigation', {name: 'linkhq pages'}),
  ).toBeVisible();
  await openPage(page, 'Folders');
  await expect(
    page.getByRole('list', {name: 'Other folders'}).getByRole('listitem'),
  ).toContainText([docs]);
});

test('creates a new project as a git repo', async () => {
  const folder = join(dir, 'pixel-tool');
  const page = await launch();

  await pickFolder(folder);
  await page.getByRole('button', {name: 'Add project'}).first().click();
  const dialog = addDialog(page);
  await dialog.getByRole('radio', {name: 'New project'}).click();
  await dialog.getByRole('button', {name: 'Choose…'}).click();
  await expect(dialog.getByLabel('Name')).toHaveValue('pixel-tool');
  await dialog.getByRole('button', {name: 'Add project'}).click();

  await expect(
    page
      .getByRole('navigation', {name: 'Projects'})
      .getByRole('link', {name: 'pixel-tool'}),
  ).toBeVisible();
  expect(existsSync(join(folder, '.git'))).toBe(true);
});

test('says why a folder in no repo cannot be added', async () => {
  const page = await launch();

  await pickFolder(dir);
  await page.getByRole('button', {name: 'Add project'}).first().click();
  await addDialog(page).getByRole('button', {name: 'Choose…'}).click();

  await expect(addDialog(page).getByRole('alert')).toHaveText(
    `${dir} is not in a git repo.`,
  );
  await expect(
    addDialog(page).getByRole('button', {name: 'Add project'}),
  ).toBeDisabled();
});

test("keeps a project's facts, rules among them, and labels, through a restart", async () => {
  const folder = repo('linkhq');
  let page = await launch();
  await addRepo(page, folder);

  await openPage(page, 'Labels');
  await addLabel(page, 'db');
  await expect(page.getByRole('textbox', {name: 'Name'})).toBeHidden();
  await openPage(page, 'Facts');
  await addFact(page, {
    name: 'Never call Xero',
    key: 'rule.no-xero',
    value: 'It is production',
  });
  await addFact(page, {
    name: 'libs/infra-db/',
    key: 'folder.infra-db',
    value: 'the database',
    label: 'db',
  });

  const shows = async (screen: Page) => {
    const main = screen.getByRole('main');
    await expect(main.getByRole('button', {name: 'Rules, 1'})).toBeVisible();
    await expect(main.getByRole('button', {name: 'Folders, 1'})).toBeVisible();
    await expect(main).toContainText('Never call XeroIt is production');
    await expect(main).toContainText('libs/infra-db/the databasedb');
  };
  await shows(page);

  await quit();
  page = await launch();
  await openPage(page, 'Facts');
  await shows(page);
  await openPage(page, 'Labels');
  await expect(
    page.getByRole('main').getByRole('button', {name: 'db', exact: true}),
  ).toBeVisible();
  await expect(page.getByLabel('1 fact', {exact: true})).toBeVisible();
});

test('says why a label is refused, and takes a removed label off its facts', async () => {
  const folder = repo('linkhq');
  const page = await launch();
  await addRepo(page, folder);
  await openPage(page, 'Labels');
  await addLabel(page, 'db');
  await expect(page.getByRole('textbox', {name: 'Name'})).toBeHidden();
  await openPage(page, 'Facts');
  await addFact(page, {
    name: 'libs/infra-db/',
    key: 'folder.infra-db',
    value: 'the database',
    label: 'db',
  });

  await openPage(page, 'Labels');
  await addLabel(page, 'db');
  await expect(page.getByRole('alert')).toHaveText(
    'The project already has a label "db".',
  );
  await page.getByRole('button', {name: 'Cancel'}).click();

  const db = page
    .getByRole('main')
    .getByRole('button', {name: 'db', exact: true});
  await db.hover();
  await page.getByRole('button', {name: 'Remove db'}).click();
  await page
    .getByRole('alertdialog', {name: 'Remove db?'})
    .getByRole('button', {name: 'Remove label'})
    .click();
  await expect(db).toBeHidden();
  await expect(page.getByRole('alertdialog')).toBeHidden();

  await openPage(page, 'Facts');
  await expect(page.getByRole('main')).toContainText(
    'libs/infra-db/the database',
  );
  await expect(page.getByRole('main')).not.toContainText(
    'libs/infra-db/the databasedb',
  );
});

test('plans a new task in a worktree of its own, on the board, which lets none into Review with work left', async () => {
  const folder = repo('linkhq');
  const page = await launch();
  await addRepo(page, folder);
  const sidebar = page.getByRole('navigation', {name: 'linkhq pages'});
  await openPage(page, 'Board');
  const column = (name: string) => page.getByRole('region', {name});
  await expect(column('To do').getByText('No tasks yet')).toBeVisible();

  await sidebar.getByRole('button', {name: 'New task'}).click();
  const dialog = page.getByRole('dialog', {name: 'New task'});
  await expect(
    dialog.getByText('It becomes LIN-1, in its own worktree.'),
  ).toBeVisible();
  await dialog.getByLabel('Title').fill('Google auth');
  await dialog.getByRole('button', {name: 'Add task'}).click();
  await expect(dialog).toBeHidden();

  await expect(sidebar).toContainText('LIN-1Google auth');
  const card = page.getByRole('main').getByRole('link', {name: 'Google auth'});
  await expect(column('To do')).toContainText('LIN-1');
  // Its worktree is where its agents will work.
  expect(
    readdirSync(join(dir, 'data', 'worktrees'), {recursive: true}),
  ).toContain(join('LIN', 'LIN-1'));

  await card.dragTo(column('Review'));
  await expect(column('To do')).toContainText(
    'Move to Review refused: Finish first: its work items (it has none yet)',
  );
  await expect(column('Review')).not.toContainText('LIN-1');

  await card.click();
  const why = page
    .getByRole('main')
    .getByRole('alert')
    .filter({hasText: 'Finish first: its work items (it has none yet)'});
  await expect(why).toBeVisible();
  await page.getByRole('tab', {name: /^Work items/}).click();
  await page.getByRole('button', {name: 'Add work item'}).first().click();
  const adding = page.getByRole('form', {name: 'Add W1'});
  await adding.getByLabel('Title').fill('Callback route');
  await adding.getByRole('button', {name: 'Add', exact: true}).click();
  await expect(adding).toBeHidden();
  await expect(page.getByRole('main')).toContainText('Callback route');
  await openPage(page, 'Board');
  await expect(column('To do')).toContainText('0/1');
});

test('shows a picture attached in the chat, which the app lets load, and keeps a copy of a file dropped on it', async () => {
  const folder = repo('linkhq');
  const page = await launch();
  await addRepo(page, folder);
  await page.getByRole('button', {name: 'Chat'}).click();
  const chat = page.getByRole('complementary', {name: 'Chat'});

  await chat.getByLabel('Files to add').setInputFiles({
    name: 'dot.png',
    mimeType: 'image/png',
    // A one-pixel PNG.
    buffer: Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
      'base64',
    ),
  });

  const preview = chat.getByRole('img', {name: 'dot.png'});
  await expect(preview).toBeVisible();
  // Loaded, not blocked: a blocked picture has no size of its own.
  await expect
    .poll(() =>
      preview.evaluate(
        img => (img as unknown as {naturalWidth: number}).naturalWidth,
      ),
    )
    .toBe(1);

  // In words, as this file is checked without the browser's own types.
  const dropped = await page.evaluateHandle(`(() => {
    const data = new DataTransfer();
    data.items.add(new File(['id,name\\n1,Acme'], 'my clients.csv'));
    return data;
  })()`);
  await chat.getByLabel('Message').dispatchEvent('drop', {
    dataTransfer: dropped,
  });
  await expect(chat.getByRole('group', {name: 'my clients.csv'})).toHaveText(
    'csv',
  );
  const sent = join(dir, 'data', 'sent-files');
  await expect
    .poll(() =>
      existsSync(sent)
        ? readdirSync(sent, {recursive: true}).filter(name =>
            String(name).endsWith('my clients.csv'),
          ).length
        : 0,
    )
    .toBe(1);
});

test('makes a task from what is typed in the command palette, and finds it again by its words after a restart', async () => {
  let page = await launch();
  await addRepo(page, repo('linkhq'));
  const palette = page.getByRole('dialog', {name: 'Search or do anything'});

  await page.keyboard.press('Control+k');
  await page.keyboard.type('Let people sign in');
  await palette.getByRole('option', {name: /^New task “Let people/}).click();
  const dialog = page.getByRole('dialog', {name: 'New task'});
  await expect(dialog.getByLabel('Title')).toHaveValue('Let people sign in');
  await dialog.getByRole('button', {name: 'Add task'}).click();
  await expect(dialog).toBeHidden();

  await quit();
  page = await launch();
  await expect(
    page.getByRole('navigation', {name: 'linkhq pages'}),
  ).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.keyboard.type('sign peo');
  const found = page.getByRole('option', {
    name: /^LIN-1, Let people sign in, .*Task$/,
  });
  await expect(found).toBeVisible();
  await page.keyboard.press('Enter');

  await expect(
    page.getByRole('heading', {name: 'Let people sign in', level: 1}),
  ).toBeVisible();
});

test('shows the window it has when it is opened again', async () => {
  await launch();
  const minimized = (to?: boolean) =>
    app!.evaluate(({BrowserWindow}, minimize) => {
      const [win] = BrowserWindow.getAllWindows();
      if (minimize) win!.minimize();
      return win!.isMinimized();
    }, to);
  await minimized(true);
  await expect.poll(() => minimized()).toBe(true);

  // It throws if the second one fails, or stays open.
  execFileSync(starts.executablePath, starts.args, {
    env: appEnv(),
    stdio: 'pipe',
    timeout: 20_000,
  });

  await expect.poll(() => minimized()).toBe(false);
});
