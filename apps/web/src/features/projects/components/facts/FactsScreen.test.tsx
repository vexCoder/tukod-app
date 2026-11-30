import {beforeEach, describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {FactsScreen} from './FactsScreen';

// The design's window: wide enough for a row's title, value, tags and key.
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

/** Two facts: the database, tagged db, and a rule. */
async function twoFacts(backend: FakeBackend, projectId: string) {
  const db = await backend.api.projects.tags.addTag({projectId, name: 'db'});
  await backend.api.projects.facts.setFact({
    projectId,
    key: 'glance.database',
    label: 'Database',
    value: 'SQLite, one migration',
    tagIds: [db.id],
  });
  await backend.api.projects.facts.setFact({
    projectId,
    key: 'rule.never-call-xero',
    label: 'Never call Xero',
    value: 'It is production',
  });
}

const bar = () => page.getByRole('banner', {name: 'Window bar'});
const addFact = () => bar().getByRole('button', {name: 'Add fact'});
const editors = () => page.getByRole('textbox', {name: 'Label'}).elements();
const empty = () => page.getByRole('heading', {name: 'No facts yet'});

describe('FactsScreen', () => {
  it('counts the facts in the window bar, with who keeps them', async () => {
    await openFacts(twoFacts);

    await expect
      .element(bar())
      .toHaveTextContent('Facts2· you and the project chat keep these');
  });

  it('shows the add editor in place of saying there are none, and says so again when it is given up', async () => {
    await openFacts();

    await expect.element(empty()).toBeVisible();
    await addFact().click();
    await expect.element(empty()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('textbox', {name: 'Label'}))
      .toHaveFocus();
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect.element(empty()).toBeVisible();
    expect(editors()).toEqual([]);
  });

  it('holds one editor open at a time: opening a fact closes the add, and adding closes the fact', async () => {
    await openFacts(twoFacts);
    const label = page.getByRole('textbox', {name: 'Label'});

    await addFact().click();
    await expect.element(label).toHaveValue('');
    await page.getByRole('button', {name: 'Database'}).click();
    await expect.element(label).toHaveValue('Database');
    expect(editors()).toHaveLength(1);

    await page.getByRole('button', {name: 'Never call Xero'}).click();
    await expect.element(label).toHaveValue('Never call Xero');
    expect(editors()).toHaveLength(1);
    await expect
      .element(page.getByRole('button', {name: 'Database'}))
      .toBeVisible();

    await addFact().click();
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

  it('shows a fact’s tags by name, leaving out one it no longer knows', async () => {
    let gone = '';
    await openFacts(async (b, projectId) => {
      await twoFacts(b, projectId);
      const api = await b.api.projects.tags.addTag({projectId, name: 'api'});
      await b.api.projects.facts.setFact({
        projectId,
        key: 'rule.never-call-xero',
        label: 'Never call Xero',
        value: 'It is production',
        tagIds: [b.tags[0]!.id, api.id],
      });
      // db went from the list, but the facts still name it.
      gone = b.tags.splice(0, 1)[0]!.id;
    });

    await expect.element(page.getByText('api', {exact: true})).toBeVisible();
    expect(page.getByText('db', {exact: true}).elements()).toEqual([]);
    expect(page.getByText(gone).elements()).toEqual([]);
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
