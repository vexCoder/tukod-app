import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Fact} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {OverviewEditor, type OverviewEditorProps} from './OverviewEditor';

/**
 * The editor in linkhq's `section`, over its facts and labels as `seed`
 * leaves them, editing the fact `seed` gives back, if any.
 */
async function openEditor(
  props: Partial<OverviewEditorProps> & {section: string},
  seed?: (backend: FakeBackend, projectId: string) => Promise<unknown>,
) {
  const onDone = vi.fn<() => void>();
  const mounted = await renderComponent(async backend => {
    const {projectId} = withProject(backend);
    const given = await seed?.(backend, projectId);
    const fact =
      given && typeof given === 'object' && 'key' in given
        ? (given as Fact)
        : undefined;
    const facts = await backend.api.projects.facts.listFacts({projectId});
    const labels = await backend.api.projects.labels.listLabels({projectId});
    return (
      <OverviewEditor
        projectId={projectId}
        facts={facts}
        labels={labels}
        onDone={onDone}
        fact={fact}
        {...props}
      />
    );
  });
  return {...mounted, onDone};
}

const saves = (backend: FakeBackend) =>
  backend.calls.filter(call => call.path === 'projects.facts.setFact');

describe('OverviewEditor', () => {
  it("asks for a rule and its why, in the rule section's words", async () => {
    await openEditor({section: 'rule'});

    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveFocus();
    await expect
      .element(page.getByRole('textbox', {name: 'The rule, and why'}))
      .toBeVisible();
    await expect.element(page.getByRole('button', {name: 'Add'})).toBeVisible();
    await expect
      .element(
        page.getByText(
          'A short name, 2–5 words; the rule and its why go below.',
        ),
      )
      .toBeVisible();
  });

  it('asks for a folder and what it is for in the folder section', async () => {
    await openEditor({section: 'folder'});

    await expect
      .element(page.getByRole('textbox', {name: 'Folder'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('textbox', {name: 'What it is for'}))
      .toBeVisible();
  });

  it('adds a rule under a key made from its words, and closes', async () => {
    const {backend, onDone} = await openEditor({section: 'rule'});

    await page.getByRole('textbox', {name: 'Name'}).fill('Never call Xero');
    await page
      .getByRole('textbox', {name: 'The rule, and why'})
      .fill('It is production.');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(saves(backend).map(call => call.input)).toEqual([
      {
        projectId: expect.any(String),
        key: 'rule.never-call-xero',
        label: 'Never call Xero',
        value: 'It is production.',
        labelIds: [],
      },
    ]);
  });

  it("gives a new fact a key of its own when its words' key is taken", async () => {
    const {backend} = await openEditor(
      {section: 'rule'},
      async (b, projectId) => {
        await b.api.projects.facts.setFact({
          projectId,
          key: 'rule.never-call-xero',
          label: 'Never call Xero',
          value: '',
        });
      },
    );

    await page.getByRole('textbox', {name: 'Name'}).fill('Never call Xero!');
    await userEvent.keyboard('{Enter}');

    await expect
      .poll(() => saves(backend).map(call => (call.input as {key: string}).key))
      .toEqual(['rule.never-call-xero-2']);
  });

  it('saves a fact edited under its own key, keeping its labels', async () => {
    const {backend, onDone} = await openEditor(
      {section: 'rule'},
      async (b, projectId) => {
        const db = await b.api.projects.labels.addLabel({
          projectId,
          name: 'db',
        });
        return b.api.projects.facts.setFact({
          projectId,
          key: 'rule.one-migration',
          label: 'One migration',
          value: 'Until the first release.',
          labelIds: [db.id],
        });
      },
    );
    const [fact] = backend.facts;

    await expect
      .element(page.getByRole('textbox', {name: 'The rule, and why'}))
      .toHaveFocus();
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toHaveValue('One migration');
    await page.getByRole('textbox', {name: 'Name'}).fill('One migration only');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect.poll(() => onDone.mock.calls.length).toBe(1);
    expect(saves(backend).map(call => call.input)).toEqual([
      {
        projectId: fact!.projectId,
        key: 'rule.one-migration',
        label: 'One migration only',
        value: 'Until the first release.',
        labelIds: [backend.labels[0]!.id],
      },
    ]);
  });

  it('shows a refusal about the label under the label, and stays open', async () => {
    const {onDone} = await openEditor({section: 'rule'});

    await page.getByRole('button', {name: 'Add'}).click();

    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .toBeInvalid();
    expect(
      page
        .getByRole('alert')
        .elements()
        .map(alert => alert.textContent),
    ).toEqual(['A fact needs a name.']);
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows any other refusal below the fields', async () => {
    const {onDone} = await openEditor({section: 'rule', projectId: 'gone'});

    await page.getByRole('textbox', {name: 'Name'}).fill('Never call Xero');
    await page.getByRole('button', {name: 'Add'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is no project "gone".');
    await expect
      .element(page.getByRole('textbox', {name: 'Name'}))
      .not.toBeInvalid();
    expect(onDone).not.toHaveBeenCalled();
  });

  it('closes without saving on Cancel or Esc', async () => {
    const {backend, onDone} = await openEditor({section: 'rule'});

    await page.getByRole('textbox', {name: 'Name'}).fill('Never call Xero');
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();

    expect(onDone).toHaveBeenCalledTimes(2);
    expect(saves(backend)).toEqual([]);
  });
});
