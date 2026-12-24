import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Fact} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {FactEditor} from './FactEditor';

/**
 * The editor in linkhq, over its facts and labels as `seed` leaves them,
 * editing the fact under `editKey`, if any.
 */
async function openEditor(
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
  editKey?: string,
  section?: string,
) {
  const onDone = vi.fn<() => void>();
  const onSaved = vi.fn<(fact: Fact) => void>();
  let projectId = '';
  const mounted = await renderComponent(async backend => {
    projectId = withProject(backend).projectId;
    await seed?.(backend, projectId);
    const facts = await backend.api.projects.facts.listFacts({projectId});
    const labels = await backend.api.projects.labels.listLabels({projectId});
    return (
      <FactEditor
        projectId={projectId}
        fact={facts.find((f: Fact) => f.key === editKey)}
        section={section}
        facts={facts}
        labels={labels}
        onDone={onDone}
        onSaved={onSaved}
      />
    );
  });
  return {...mounted, onDone, onSaved, projectId};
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

const label = () => page.getByRole('textbox', {name: 'Name'});
const key = () => page.getByRole('textbox', {name: 'Key'});
const value = () => page.getByRole('textbox', {name: 'Value'});
/** The Lucide icon before its fields, by name, like `scroll-text`. */
const icon = () =>
  [...document.querySelector('form svg')!.classList]
    .find(name => name.startsWith('lucide-'))
    ?.slice('lucide-'.length);
const paths = (backend: FakeBackend) => backend.calls.map(call => call.path);

describe('FactEditor', () => {
  it('adds a fact, focused on its label, with an empty key asking for section.name', async () => {
    await openEditor();

    await expect.element(label()).toHaveFocus();
    await expect.element(key()).toHaveValue('');
    await expect.element(key()).toHaveAttribute('placeholder', 'section.name');
    await expect.element(page.getByRole('button', {name: 'Add'})).toBeVisible();
    await expect
      .element(page.getByText('Every agent here reads it from its next turn'))
      .toBeVisible();
  });

  it('adds to its section a fact whose key is made from its label while none is typed', async () => {
    const {backend, onDone, projectId} = await openEditor(
      twoFacts,
      undefined,
      'rule',
    );

    expect(icon()).toBe('scroll-text');
    await label().fill('Never call Xero');
    // rule.never-call-xero is taken, so the next one.
    await expect
      .element(key())
      .toHaveAttribute('placeholder', 'rule.never-call-xero-2');
    await value().fill('Not even in tests');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(backend.calls).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'rule.never-call-xero-2',
          label: 'Never call Xero',
          value: 'Not even in tests',
          labelIds: [],
        },
      },
    ]);
  });

  it('adds a fact to its section under the key typed, when one is', async () => {
    const {backend, projectId} = await openEditor(undefined, undefined, 'rule');

    await label().fill('Build');
    await key().fill('command.build');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(() => backend.calls)
      .toEqual([
        {
          path: 'projects.facts.setFact',
          input: {
            projectId,
            key: 'command.build',
            label: 'Build',
            value: '',
            labelIds: [],
          },
        },
      ]);
  });

  it('opens a fact with its label, key and value, focused on its value', async () => {
    await openEditor(twoFacts, 'glance.database');

    await expect.element(value()).toHaveFocus();
    await expect.element(label()).toHaveValue('Database');
    await expect.element(key()).toHaveValue('glance.database');
    await expect.element(value()).toHaveValue('SQLite, one migration');
    await expect
      .element(page.getByRole('button', {name: 'Remove db'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Save'}))
      .toBeVisible();
  });

  it('takes the icon of the section its key is in, as it is typed', async () => {
    await openEditor();

    expect(icon()).toBe('list');
    await key().fill('rule.no-xero');
    await expect.poll(icon).toBe('scroll-text');
    await key().fill(' command.build ');
    await expect.poll(icon).toBe('terminal');
    await key().fill('people.will');
    await expect.poll(icon).toBe('user');
    await key().fill('deploy-notes.where');
    await expect.poll(icon).toBe('list');
  });

  it('adds the fact under its key, trimmed, then says what was kept and closes', async () => {
    const {backend, onDone, onSaved, projectId} = await openEditor();

    await label().fill('Build');
    await key().fill(' command.build ');
    await value().fill('pnpm build');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(backend.calls).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'command.build',
          label: 'Build',
          value: 'pnpm build',
          labelIds: [],
        },
      },
    ]);
    expect(onSaved.mock.calls).toEqual([
      [expect.objectContaining({key: 'command.build', label: 'Build'})],
    ]);
  });

  it('saves a fact under its own key, removing nothing', async () => {
    const {backend, onDone, projectId} = await openEditor(
      twoFacts,
      'glance.database',
    );

    await value().fill('SQLite, in one file');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(backend.calls).toEqual([
      {
        path: 'projects.facts.setFact',
        input: {
          projectId,
          key: 'glance.database',
          label: 'Database',
          value: 'SQLite, in one file',
          labelIds: [backend.labels[0]!.id],
        },
      },
    ]);
  });

  it('saves a fact under a new key first, then removes it from its old one', async () => {
    const {backend, onDone, projectId} = await openEditor(
      twoFacts,
      'glance.database',
    );

    await key().fill('glance.db');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(backend.calls).toEqual([
      {
        path: 'projects.facts.setFact',
        input: expect.objectContaining({projectId, key: 'glance.db'}),
      },
      {
        path: 'projects.facts.removeFact',
        input: {projectId, key: 'glance.database'},
      },
    ]);
  });

  it('won’t take the key another fact has, saying so under the key, and asks nothing', async () => {
    const {backend, onDone} = await openEditor(twoFacts, 'glance.database');

    await key().fill('rule.never-call-xero ');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.element(key()).toBeInvalid();
    await expect
      .element(
        page.getByText('Another fact has the key "rule.never-call-xero".'),
      )
      .toBeVisible();
    await expect.element(label()).not.toBeInvalid();
    expect(paths(backend)).toEqual([]);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('says why the backend refused a key, under the key', async () => {
    const {onDone} = await openEditor();

    await label().fill('Build');
    await key().fill('Command Build');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect.element(key()).toBeInvalid();
    await expect
      .element(
        page.getByText(
          '"Command Build" is not a fact key. Use lower-case words, digits and hyphens, joined by dots, like glance.language.',
        ),
      )
      .toBeVisible();
    await expect.element(label()).not.toBeInvalid();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('says why the backend refused a label, under the label', async () => {
    const {onDone} = await openEditor();

    await key().fill('command.build');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect.element(label()).toBeInvalid();
    await expect.element(key()).not.toBeInvalid();
    expect(
      page
        .getByRole('alert')
        .elements()
        .map(alert => alert.textContent),
    ).toEqual(['A fact needs a name.']);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows any other refusal below its fields', async () => {
    const onDone = vi.fn<() => void>();
    await renderComponent(() => (
      <FactEditor projectId="gone" facts={[]} labels={[]} onDone={onDone} />
    ));

    await label().fill('Build');
    await key().fill('command.build');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is no project "gone".');
    await expect.element(label()).not.toBeInvalid();
    await expect.element(key()).not.toBeInvalid();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('closes on Cancel or Esc, saving nothing', async () => {
    const {backend, onDone, onSaved} = await openEditor(
      twoFacts,
      'glance.database',
    );

    await value().fill('Postgres');
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();

    expect(onDone).toHaveBeenCalledTimes(2);
    expect(onSaved).not.toHaveBeenCalled();
    expect(paths(backend)).toEqual([]);
  });
});
