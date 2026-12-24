import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {FactsScreen} from './FactsScreen';

// The design's window: wide enough for a row's title, value, labels and key.
beforeEach(async () => {
  await page.viewport(1440, 900);
});

/** linkhq's facts, as `seed` leaves them. */
async function openFacts(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    return <FactsScreen projectId={projectId} />;
  });
  await expect
    .element(page.getByRole('heading', {name: 'Facts'}))
    .toBeVisible();
  return {...mounted, projectId};
}

/** Two facts: the database, labelled db, and a rule. */
async function twoFacts(backend: FakeBackend, projectId: string) {
  const db = await backend.api.projects.labels.addLabel({
    projectId,
    name: 'db',
  });
  await backend.api.projects.facts.setFact({
    projectId,
    key: 'glance.database',
    label: 'Database',
    value: 'SQLite, one migration',
    labelIds: [db.id],
  });
  await backend.api.projects.facts.setFact({
    projectId,
    key: 'rule.never-call-xero',
    label: 'Never call Xero',
    value: 'It is production',
  });
}

const bar = () => page.getByRole('banner', {name: 'Window bar'});
const addRule = () => page.getByRole('button', {name: 'Add rule'});
/** The list's group bands and add rows, top to bottom. */
const outline = () =>
  [
    ...document.querySelectorAll<HTMLElement>(
      '[aria-expanded], button:not([aria-expanded])',
    ),
  ]
    .map(el => el.getAttribute('aria-label') ?? el.textContent)
    .filter(text => /^(Add|[A-Z][a-z]+, \d)/.test(text ?? ''));
const editors = () => page.getByRole('textbox', {name: 'Name'}).elements();
const empty = () => page.getByRole('heading', {name: 'No facts yet'});

describe('FactsScreen', () => {
  it('counts the facts in the window bar, with who keeps them, and adds nothing there', async () => {
    await openFacts(twoFacts);

    await expect
      .element(bar())
      .toHaveTextContent('Facts2· you and the chat keep these');
    expect(bar().getByRole('button').elements()).toEqual([]);
  });

  it('ends the stack, the rules, the commands and the people with a row to add one, even while one is empty', async () => {
    await openFacts(twoFacts);

    expect(outline()).toEqual([
      'Stack, 1',
      'Add to the stack',
      'Rules, 1',
      'Add rule',
      'Commands, 0',
      'Add command',
      'People, 0',
      'Add person',
    ]);
  });

  it('adds a rule where its add row was, its key made from its label', async () => {
    const {backend, projectId} = await openFacts(twoFacts);

    await addRule().click();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveFocus();
    await expect.element(addRule()).not.toBeInTheDocument();
    await page
      .getByRole('textbox', {name: 'Name'})
      .fill('Ask before migrating');
    await page.getByRole('textbox', {name: 'Value'}).fill('Always');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('button', {name: 'Ask before migrating'}))
      .toBeVisible();
    await expect.element(addRule()).toBeVisible();
    expect(
      backend.calls.filter(call => call.path === 'projects.facts.setFact'),
    ).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'rule.ask-before-migrating',
          label: 'Ask before migrating',
          value: 'Always',
          labelIds: [],
        },
      },
    ]);
  });

  it('says there are none, and what to ask the chat, keeping a button to add the first by hand, under the key typed', async () => {
    const {backend, projectId} = await openFacts();

    await expect.element(empty()).toBeVisible();
    await expect
      .element(
        page.getByText('“Look over the repo and write down what you find.”'),
      )
      .toBeVisible();
    await page.getByRole('button', {name: 'Add fact'}).click();
    await expect.element(empty()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveFocus();
    await page.getByRole('textbox', {name: 'Name'}).fill('libs/infra-db/');
    await page.getByRole('textbox', {name: 'Key'}).fill('folder.infra-db');
    await page.getByRole('textbox', {name: 'Value'}).fill('the database');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('button', {name: 'libs/infra-db/'}))
      .toBeVisible();
    expect(
      backend.calls.filter(call => call.path === 'projects.facts.setFact'),
    ).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'folder.infra-db',
          label: 'libs/infra-db/',
          value: 'the database',
          labelIds: [],
        },
      },
    ]);
  });

  it('holds one editor open at a time: opening a fact closes the add, and adding closes the fact', async () => {
    await openFacts(twoFacts);
    const label = page.getByRole('textbox', {name: 'Name'});

    await addRule().click();
    await expect.element(label).toHaveValue('');
    await page.getByRole('button', {name: 'Database'}).click();
    await expect.element(label).toHaveValue('Database');
    expect(editors()).toHaveLength(1);
    await expect.element(addRule()).toBeVisible();

    await page.getByRole('button', {name: 'Never call Xero'}).click();
    await expect.element(label).toHaveValue('Never call Xero');
    expect(editors()).toHaveLength(1);
    await expect
      .element(page.getByRole('button', {name: 'Database'}))
      .toBeVisible();

    await page.getByRole('button', {name: 'Add command'}).click();
    await expect.element(label).toHaveValue('');
    expect(editors()).toHaveLength(1);
    await expect
      .element(page.getByRole('button', {name: 'Never call Xero'}))
      .toBeVisible();
  });

  it('opens a fact from its pencil, as from its row', async () => {
    await openFacts(twoFacts);

    await page.getByRole('button', {name: 'Database'}).hover();
    await page.getByRole('button', {name: 'Edit Database'}).click();

    await expect
      .element(page.getByRole('textbox', {name: 'Key'}))
      .toHaveValue('glance.database');
  });

  it('shows a fact’s labels by name, leaving out one it no longer knows', async () => {
    let gone = '';
    await openFacts(async (b, projectId) => {
      await twoFacts(b, projectId);
      const api = await b.api.projects.labels.addLabel({
        projectId,
        name: 'api',
      });
      await b.api.projects.facts.setFact({
        projectId,
        key: 'rule.never-call-xero',
        label: 'Never call Xero',
        value: 'It is production',
        labelIds: [b.labels[0]!.id, api.id],
      });
      // db went from the list, but the facts still name it.
      gone = b.labels.splice(0, 1)[0]!.id;
    });

    await expect.element(page.getByText('api', {exact: true})).toBeVisible();
    expect(page.getByText('db', {exact: true}).elements()).toEqual([]);
    expect(page.getByText(gone).elements()).toEqual([]);
  });

  it('shows a command by the command and a folder by its path, as code', async () => {
    await openFacts(async (b, projectId) => {
      await twoFacts(b, projectId);
      // Wrapped in backticks, the way an agent may write it.
      await b.api.projects.facts.setFact({
        projectId,
        key: 'command.dev',
        label: '`pnpm dev`',
        value: 'Runs the desktop app with the web hot-reloading.',
      });
      await b.api.projects.facts.setFact({
        projectId,
        key: 'folder.infra-db',
        label: 'libs/infra-db',
        value: 'The database',
      });
    });

    const font = (text: string) =>
      getComputedStyle(page.getByText(text, {exact: true}).element())
        .fontFamily;
    expect(font('pnpm dev')).toMatch(/Iosevka/);
    expect(font('libs/infra-db')).toMatch(/Iosevka/);
    expect(font('Never call Xero')).not.toMatch(/Iosevka/);
  });

  it('fades the value saved in its editor in as its row comes back, instead of playing it in', async () => {
    await openFacts(twoFacts);
    const value = 'SQLite, in one file';
    // How the value's own words look, frame by frame, and whether any row
    // plays its words in.
    const opacities: number[] = [];
    let decrypted = false;
    let watching = true;
    const frame = () => {
      const words = [...document.querySelectorAll('span')].find(
        span => span.textContent === value && span.children.length === 0,
      );
      if (words) opacities.push(Number(getComputedStyle(words).opacity));
      if (document.querySelector('[data-decrypting]')) decrypted = true;
      if (watching) requestAnimationFrame(frame);
    };

    await page.getByRole('button', {name: 'Database'}).click();
    await page.getByRole('textbox', {name: 'Value'}).fill(value);
    frame();
    await userEvent.keyboard('{Enter}');
    await expect.element(page.getByText(value)).toBeVisible();
    await new Promise(resolve => setTimeout(resolve, 400));
    watching = false;

    expect(Math.min(...opacities)).toBeLessThan(0.5);
    expect(opacities.at(-1)).toBe(1);
    expect(decrypted).toBe(false);
  });

  it('says why a removal was refused, and keeps the fact', async () => {
    const {backend} = await openFacts(twoFacts);
    // The chat removed it a moment ago; the list still shows it.
    backend.facts.splice(0, 1);

    await page.getByRole('button', {name: 'Database'}).hover();
    await page.getByRole('button', {name: 'Remove Database'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The project has no fact "glance.database".');
    await expect
      .element(page.getByRole('button', {name: 'Database'}))
      .toBeVisible();
  });

  it('clears a refused removal’s reason once a removal works', async () => {
    const {backend} = await openFacts(twoFacts);
    backend.facts.splice(0, 1);

    await page.getByRole('button', {name: 'Database'}).hover();
    await page.getByRole('button', {name: 'Remove Database'}).click();
    await expect.element(page.getByRole('alert')).toBeVisible();
    await page.getByRole('button', {name: 'Never call Xero'}).hover();
    await page.getByRole('button', {name: 'Remove Never call Xero'}).click();

    await expect
      .element(page.getByRole('button', {name: 'Never call Xero'}))
      .not.toBeInTheDocument();
    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
  });
});
