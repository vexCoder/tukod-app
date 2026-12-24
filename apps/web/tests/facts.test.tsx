import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderAppAfter, withProject} from '@/testing/render-app';

// The design's window: wide enough for a row's title, value, labels and key.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** linkhq on its Facts page, once `seed` has filled it in. */
async function openFacts(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const app = await renderAppAfter(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return `/projects/${projectId}/facts`;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Facts'}))
    .toBeVisible();
  return {...app, projectId};
}

/** A few facts in four sections, two of them labelled. */
async function someFacts(backend: FakeBackend, projectId: string) {
  const {facts, labels} = backend.api.projects;
  const db = await labels.addLabel({projectId, name: 'db'});
  const api = await labels.addLabel({projectId, name: 'api'});
  await facts.setFact({
    projectId,
    key: 'command.build',
    label: 'Build',
    value: 'pnpm build',
  });
  await facts.setFact({
    projectId,
    key: 'glance.language',
    label: 'Language',
    value: 'TypeScript, strict, ESM',
  });
  await facts.setFact({
    projectId,
    key: 'rule.never-call-xero',
    label: 'Never call Xero',
    value: 'It is production: a call moves real money',
    labelIds: [api.id],
  });
  await facts.setFact({
    projectId,
    key: 'glance.database',
    label: 'Database',
    value: 'SQLite, one migration',
    labelIds: [db.id],
  });
  await facts.setFact({
    projectId,
    key: 'project.about',
    label: 'What it is',
    value: 'Short links for the team',
  });
  return {db, api};
}

/** A band's name, like `Stack, 2`. */
const band = (name: string) => page.getByRole('button', {name, exact: true});

/** The rows under a band. */
function group(name: string) {
  const panel = band(name).element().getAttribute('aria-controls');
  return page.elementLocator(document.getElementById(panel!)!);
}

const bands = () =>
  page
    .getByRole('button', {name: /^[A-Z][a-z]+, \d+$/})
    .elements()
    .map(element => element.getAttribute('aria-label'));

describe('the facts page', () => {
  it('lists the facts by section, About, Stack, Rules, Commands and People in that order, each with its value, labels and key', async () => {
    await openFacts(someFacts);

    await expect
      .element(page.getByText('· you and the chat keep these'))
      .toBeVisible();
    expect(bands()).toEqual([
      'About, 1',
      'Stack, 2',
      'Rules, 1',
      'Commands, 1',
      'People, 0',
    ]);
    await expect
      .element(group('About, 1'))
      .toHaveTextContent('What it isShort links for the teamproject.about');
    await expect
      .element(group('Stack, 2'))
      .toHaveTextContent(
        'LanguageTypeScript, strict, ESMglance.languageDatabaseSQLite, one migrationdbglance.databaseAdd to the stack',
      );
    await expect
      .element(group('Rules, 1'))
      .toHaveTextContent(
        'Never call XeroIt is production: a call moves real moneyapirule.never-call-xeroAdd rule',
      );
    await expect
      .element(group('Commands, 1'))
      .toHaveTextContent('Buildpnpm buildcommand.buildAdd command');
  });

  it('opens a fact in place and saves its label, value and labels', async () => {
    const {backend, projectId} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Database'}).click();
    await expect
      .element(page.getByText('Every agent here reads it from its next turn'))
      .toBeVisible();
    await expect
      .element(page.getByLabelText('Key'))
      .toHaveValue('glance.database');
    await expect.element(page.getByLabelText('Value')).toHaveFocus();
    await page.getByLabelText('Name').fill('Storage');
    await page.getByLabelText('Value').fill('SQLite, in one file');
    await page.getByRole('button', {name: 'Remove db'}).click();
    await page.getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'api'}).click();
    await page.getByLabelText('Name').click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(group('Stack, 2'))
      .toHaveTextContent(
        'LanguageTypeScript, strict, ESMglance.languageStorageSQLite, in one fileapiglance.databaseAdd to the stack',
      );
    const [, api] = backend.labels;
    expect(backend.facts.find(f => f.key === 'glance.database')).toMatchObject({
      projectId,
      label: 'Storage',
      value: 'SQLite, in one file',
      labelIds: [api!.id],
    });
  });

  it('moves a fact under its new key to the new key’s section, leaving none under the old one', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Edit Build'}).click();
    await page.getByLabelText('Key').fill('rule.build-first');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.element(band('Rules, 2')).toBeVisible();
    await expect
      .element(group('Rules, 2'))
      .toHaveTextContent(
        'Never call XeroIt is production: a call moves real moneyapirule.never-call-xeroBuildpnpm buildrule.build-firstAdd rule',
      );
    // Commands stays, empty, with its add row.
    expect(bands()).toEqual([
      'About, 1',
      'Stack, 2',
      'Rules, 2',
      'Commands, 0',
      'People, 0',
    ]);
    expect(backend.facts.map(f => f.key)).toEqual([
      'glance.language',
      'rule.never-call-xero',
      'glance.database',
      'project.about',
      'rule.build-first',
    ]);
    expect(
      backend.calls
        .filter(c => /setFact|removeFact/.test(c.path))
        .map(c => [c.path, (c.input as {key: string}).key]),
    ).toEqual([
      ['projects.facts.setFact', 'rule.build-first'],
      ['projects.facts.removeFact', 'command.build'],
    ]);
  });

  it('adds a command from the row that ends Commands, under the key typed', async () => {
    const {backend, projectId} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Add command'}).click();
    await expect.element(page.getByLabelText('Name')).toHaveFocus();
    await page.getByLabelText('Name').fill('Test');
    await page.getByLabelText('Key').fill('command.test');
    await page.getByLabelText('Value').fill('pnpm test');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(group('Commands, 2'))
      .toHaveTextContent(
        'Buildpnpm buildcommand.buildTestpnpm testcommand.testAdd command',
      );
    await expect.element(page.getByLabelText('Name')).not.toBeInTheDocument();
    expect(backend.facts.at(-1)).toMatchObject({
      projectId,
      key: 'command.test',
      label: 'Test',
      value: 'pnpm test',
      labelIds: [],
    });
  });

  it('says why a key is refused, under it, and keeps the editor open', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Add command'}).click();
    await page.getByLabelText('Name').fill('Deploys');
    await page.getByLabelText('Key').fill('Deploy Notes');
    await page.getByRole('button', {name: 'Add', exact: true}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(
        '"Deploy Notes" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.',
      );
    await expect
      .element(page.getByLabelText('Key'))
      .toHaveAttribute('aria-invalid', 'true');
    expect(backend.facts).toHaveLength(5);
  });

  it('says why a blank label is refused, under it', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Edit Build'}).click();
    await page.getByLabelText('Name').fill('  ');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('A fact needs a name.');
    await expect
      .element(page.getByLabelText('Name'))
      .toHaveAttribute('aria-invalid', 'true');
    expect(backend.facts.find(f => f.key === 'command.build')).toMatchObject({
      label: 'Build',
    });
  });

  it('won’t give a fact the key another one has', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Edit Build'}).click();
    await page.getByLabelText('Key').fill('glance.language');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('Another fact has the key "glance.language".');
    expect(backend.calls.map(c => c.path)).not.toContain(
      'projects.facts.setFact',
    );
    expect(backend.facts.find(f => f.key === 'glance.language')).toMatchObject({
      label: 'Language',
      value: 'TypeScript, strict, ESM',
    });
  });

  it('gives up editing with Cancel or Esc, changing nothing', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Edit Build'}).click();
    await page.getByLabelText('Value').fill('pnpm build --all');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(page.getByLabelText('Value')).not.toBeInTheDocument();
    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Edit Build'}).click();
    await page.getByLabelText('Value').fill('pnpm build --all');
    await userEvent.keyboard('{Escape}');

    await expect.element(page.getByLabelText('Value')).not.toBeInTheDocument();
    await expect
      .element(group('Commands, 1'))
      .toHaveTextContent('Buildpnpm buildcommand.buildAdd command');
    expect(backend.calls.map(c => c.path)).not.toContain(
      'projects.facts.setFact',
    );
  });

  it('removes a fact, leaving Commands empty with its add row', async () => {
    const {backend} = await openFacts(someFacts);

    await page.getByRole('button', {name: 'Build'}).hover();
    await page.getByRole('button', {name: 'Remove Build'}).click();

    await expect.element(band('Commands, 1')).not.toBeInTheDocument();
    expect(bands()).toEqual([
      'About, 1',
      'Stack, 2',
      'Rules, 1',
      'Commands, 0',
      'People, 0',
    ]);
    // Once the row has faded out.
    await expect
      .poll(
        () =>
          document.getElementById(
            band('Commands, 0').element().getAttribute('aria-controls')!,
          )?.textContent,
      )
      .toBe('Add command');
    expect(backend.facts.map(f => f.key)).not.toContain('command.build');
  });

  it('says there are no facts yet, and what to ask the chat', async () => {
    await openFacts();

    await expect
      .element(page.getByRole('heading', {name: 'No facts yet'}))
      .toBeVisible();
    await expect
      .element(page.getByText('Ask the chat to look over the repo.'))
      .toBeVisible();
    await expect
      .element(
        page.getByText('“Look over the repo and write down what you find.”'),
      )
      .toBeVisible();
  });
});

describe('a fact the chat changes', () => {
  it('plays its new words in while you look', async () => {
    const {backend} = await openFacts(async (b, projectId) => {
      await b.api.projects.facts.setFact({
        projectId,
        key: 'rule.no-xero',
        label: 'Never call Xero',
        value: 'It is production',
      });
    });
    await page.getByRole('button', {name: 'Chat'}).click();
    const composer = page.getByRole('textbox', {name: 'Message'});
    await expect.element(composer).toBeVisible();
    const [chat] = backend.sessions;
    backend.agentHolds(chat!.id);
    await composer.fill('Say it is billed too');
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText('working')).toBeVisible();

    // The chat's agent rewrites the fact on its turn.
    backend.facts[0]!.value = 'It is production, and billed by the minute';
    backend.release(chat!.id);

    await expect
      .poll(() => document.querySelector('[data-decrypting]') !== null)
      .toBe(true);
    await expect
      .element(page.getByText('It is production, and billed by the minute'))
      .toBeVisible();
    expect(document.querySelector('[data-decrypting]')).toBeNull();
  });
});
