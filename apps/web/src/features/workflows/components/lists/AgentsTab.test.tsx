import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useWorkflow} from '../../api/workflows';
import {TUKOD_LATER} from '../../utils/preview';
import {AgentsTab} from './AgentsTab';
import {ColumnsTab} from './ColumnsTab';

function Tab({id}: {id: string}) {
  const {data} = useWorkflow(id);
  return <AgentsTab whole={data} />;
}

function Columns({id}: {id: string}) {
  const {data} = useWorkflow(id);
  return <ColumnsTab whole={data} />;
}

/** The Agents tab of the first saved workflow, once `seed` has filled the backend. */
async function openTab(seed?: (backend: FakeBackend) => Promise<unknown>) {
  return renderComponent(async backend => {
    await seed?.(backend);
    return <Tab id={backend.workflows[0]!.id} />;
  });
}

const rows = () =>
  page.getByRole('list', {name: 'Agents'}).getByRole('listitem');
const row = (name: string) =>
  page
    .getByRole('list', {name: 'Agents'})
    .getByRole('button', {name, exact: true});
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);
const optionTexts = () =>
  page
    .getByRole('option')
    .elements()
    .map(e => e.textContent);

async function choose(label: string, option: string) {
  await page.getByRole('combobox', {name: label}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
}

/** Build's role, as the Default workflow has it. */
const BUILD_INSTRUCTIONS =
  "You build the task's work items. Follow the project's rules, about testing too: run what they say to run, and nothing they say not to.";
/** Build's role, as the backend gives it to the agent. */
const BUILD_ROLE = `## Your role as Build\n${BUILD_INSTRUCTIONS}`;

describe('AgentsTab', () => {
  it('says how each agent is set up and how many nodes tell it something', async () => {
    await openTab(b =>
      b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
        mode: 'plan',
        effort: 'high',
      }),
    );

    // Build does the work items and hears of an approval; the comment goes to the column's agent.
    await expect
      .poll(() =>
        rows()
          .elements()
          .map(r => r.textContent),
      )
      .toEqual([
        'BuildClaude Code · auto2 nodes',
        'ReviewerClaude Code · plan · high0 nodes',
      ]);
  });

  it('offers only what the chosen coding agent reports, each starting on Default with Settings’ value beside it', async () => {
    await openTab(async b => {
      b.codingAgents[0]!.defaults.model = 'opus';
      b.codingAgents[0]!.defaults.autoCompact = 400_000;
      b.codingAgents[1]!.defaults.effort = 'high';
    });

    await row('Build').click();
    await page.getByRole('combobox', {name: 'Coding agent'}).click();
    expect(optionTexts()).toEqual(['Claude Code', 'Antigravity']);
    await page.getByRole('option', {name: 'Claude Code'}).click();
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
    await page.getByRole('combobox', {name: 'Mode'}).click();
    expect(optionTexts()).toEqual([
      'Default',
      'Ask',
      'Accept edits',
      'Plan',
      'Auto',
      'Bypass permissions',
    ]);
    await page.getByRole('option', {name: 'Auto'}).click();
    await expect
      .element(page.getByRole('combobox', {name: 'Model'}))
      .toHaveTextContent('Default');
    await expect.element(page.getByText('Opus, from Settings')).toBeVisible();
    await expect
      .element(page.getByText("Claude Code's own default").first())
      .toBeVisible();
    await expect
      .element(page.getByRole('combobox', {name: 'Auto-compact'}))
      .toHaveTextContent('Default');
    await expect.element(page.getByText('400K, from Settings')).toBeVisible();
    await page.getByRole('combobox', {name: 'Auto-compact'}).click();
    // The Mode list may still be closing.
    await expect
      .poll(optionTexts)
      .toEqual([
        'Default',
        'Auto',
        '1M',
        '500K',
        '400K',
        '300K',
        '200K',
        '100K',
        'Off',
      ]);
    await page.getByRole('option', {name: 'Default'}).click();
    await expect
      .element(
        page.getByText(
          "Options read from Claude Code. Default follows Settings; Auto-compact is fixed when Build's conversation starts.",
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('combobox', {name: 'Fork from'}))
      .not.toBeInTheDocument();
    await expect.element(page.getByText(/fork/i)).not.toBeInTheDocument();

    await choose('Coding agent', 'Antigravity');
    await page.getByRole('combobox', {name: 'Model'}).click();

    expect(optionTexts()).toEqual([
      'Default',
      'Gemini 4 Neon',
      'Gemini 4 Carbon',
      'Gemini 4 Hydrogen',
      'Gemini Pro Orchestrator (Neon)',
      'Gemini Pro Orchestrator',
      'Gemini Pro Orchestrator (Argon)',
      'Claude Opus 5.5',
      'Claude Sonnet 5.5',
    ]);
    await page.getByRole('option', {name: 'Default'}).click();
    await expect
      .element(page.getByRole('combobox', {name: 'Effort'}))
      .toHaveTextContent('Default');
    await expect.element(page.getByText('High, from Settings')).toBeVisible();
    await expect
      .element(page.getByRole('combobox', {name: 'Auto-compact'}))
      .not.toBeInTheDocument();
    await expect
      .element(
        page.getByText(
          'Options read from Antigravity. Default follows Settings.',
        ),
      )
      .toBeVisible();
  });

  it('saves what changed, Default as none', async () => {
    const {backend} = await openTab();

    await row('Build').click();
    await choose('Mode', 'Default');
    await choose('Model', 'Sonnet');
    await choose('Effort', 'High');
    await choose('Auto-compact', '500K');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(rows().first())
      .toHaveTextContent('BuildClaude Code · high2 nodes');
    const build = backend.agents[0]!;
    expect(inputsOf(backend, 'workflows.agents.updateAgent')).toEqual([
      {
        id: build.id,
        name: 'Build',
        agent: 'claude-code',
        mode: null,
        model: 'sonnet',
        effort: 'high',
        autoCompact: 500_000,
        instructions: build.instructions,
      },
    ]);
  });

  it('puts another coding agent’s options back on Default', async () => {
    const {backend} = await openTab(async b => {
      const build = b.agents[0]!;
      await b.api.workflows.agents.updateAgent({
        id: build.id,
        model: 'opus',
        effort: 'max',
        autoCompact: 'off',
      });
    });

    await row('Build').click();
    await choose('Coding agent', 'Antigravity');
    for (const setting of ['Mode', 'Model', 'Effort']) {
      await expect
        .element(page.getByRole('combobox', {name: setting}))
        .toHaveTextContent('Default');
    }
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.agents.updateAgent'))
      .toEqual([
        expect.objectContaining({
          agent: 'antigravity',
          mode: null,
          model: null,
          effort: null,
          autoCompact: null,
        }),
      ]);
  });

  it('keeps a model no longer offered, in orange, and says what is used instead', async () => {
    await openTab(async b => {
      b.codingAgents[1]!.defaults.model = 'gemini-4-neon';
      await b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
        agent: 'antigravity',
        model: 'gemini-3-5-flash',
      });
    });

    await row('Reviewer').click();
    const model = page.getByRole('combobox', {name: 'Model'});

    await expect
      .element(model)
      .toHaveTextContent('gemini-3-5-flash · no longer offered');
    expect(getComputedStyle(model.element()).borderBottomColor).toBe(
      'rgb(229, 115, 79)',
    );
    await expect
      .element(
        page.getByText(
          'Antigravity no longer offers gemini-3-5-flash. Reviewer uses Default · Gemini 4 Neon until you pick another.',
        ),
      )
      .toBeVisible();
  });

  it('previews a saved workflow’s agent as written: no tukod part yet, then its saved role', async () => {
    await openTab();

    await row('Build').click();
    await page
      .getByRole('button', {
        name: 'Preview · what Build starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(`tukod · always${TUKOD_LATER}`);
    await expect
      .element(page.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(`Build · Role${BUILD_ROLE}`, {
        normalizeWhitespace: false,
      });
    await expect
      .element(page.getByRole('region', {name: 'This message'}))
      .not.toBeInTheDocument();
  });

  it('has a Role, in a box, saying what it is for and that a Send brings the rest', async () => {
    await openTab();

    await row('Build').click();
    const role = page.getByRole('textbox', {name: 'Role'});

    await expect.element(role).toHaveValue(BUILD_INSTRUCTIONS);
    await expect
      .element(role)
      .toHaveAccessibleDescription(
        "What Build is for, in its own words. Project, rules, task and item aren't added here: a Send puts them in its message.",
      );
    expect(getComputedStyle(role.element()).borderTopWidth).toBe('1px');
    await expect.element(page.getByText(/built from/i)).not.toBeInTheDocument();
  });

  it('says the preview shows the role as saved until it is, then shows the new one', async () => {
    await openTab();

    await row('Build').click();
    await page.getByRole('textbox', {name: 'Role'}).fill('You build.');
    await expect
      .element(
        page.getByText('It shows the role as saved: Save to see your change.'),
      )
      .toBeVisible();
    await page.getByRole('button', {name: 'Save'}).click();
    await row('Build').click();
    await page
      .getByRole('button', {
        name: 'Preview · what Build starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent('Build · Role## Your role as Build You build.');
    await expect
      .element(
        page.getByText('It shows the role as saved: Save to see your change.'),
      )
      .not.toBeInTheDocument();
  });

  it('says an agent no node tells anything is told nothing yet', async () => {
    await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Reviewer');
    await page
      .getByRole('button', {
        name: 'Preview · what Reviewer starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'Nothing is said to it yet'}))
      .toHaveTextContent(
        'Nothing is said to it yetReviewer is told its instructions with the first message to it. Pick it in a Send or a Do work items on the canvas to see them here.',
      );
  });

  it('says why a blank name is refused', async () => {
    await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('An agent needs a name.');
  });

  it('removes an agent from its menu, and from the columns whose comments it got', async () => {
    const {backend} = await renderComponent(backend => {
      const id = backend.workflows[0]!.id;
      return (
        <>
          <Tab id={id} />
          <Columns id={id} />
        </>
      );
    });
    const columnAgents = () =>
      page
        .getByRole('list', {name: 'Columns'})
        .getByRole('listitem')
        .elements()
        .map(r => /Build|no agent/.exec(r.textContent!)?.[0]);
    await expect
      .poll(columnAgents)
      .toEqual(['Build', 'Build', 'Build', 'Build']);

    await row('Build').hover();
    await page.getByRole('button', {name: "Build's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove agent'}).click();

    await expect.element(row('Build')).not.toBeInTheDocument();
    await expect
      .poll(columnAgents)
      .toEqual(['no agent', 'no agent', 'no agent', 'no agent']);
    expect(inputsOf(backend, 'workflows.agents.removeAgent')).toHaveLength(1);
  });
});
