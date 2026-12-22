import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useWorkflow} from '../../api/workflows';
import {AgentsTab} from './AgentsTab';

function Tab({id}: {id: string}) {
  const {data} = useWorkflow(id);
  return <AgentsTab whole={data} />;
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

/** What a new agent starts with: every block. */
const EVERY_BLOCK = '{tukod}\n\n{project}\n\n{rules}\n\n{task}';
const instructions = () => page.getByRole('textbox', {name: 'Instructions'});
/** What the editor says when the agent isn't given the rules. */
const noRules = () => page.getByRole('note');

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

    // Build is told to do the work items, to carry on, and of an approval.
    await expect
      .poll(() =>
        rows()
          .elements()
          .map(r => r.textContent),
      )
      .toEqual([
        'BuildClaude Code · auto3 nodes',
        'ReviewerClaude Code · plan · high0 nodes',
      ]);
  });

  it('shows each agent with the logo of the coding agent it runs on', async () => {
    await openTab(b =>
      b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Reviewer',
        agent: 'antigravity',
      }),
    );

    await expect.element(row('Reviewer')).toBeVisible();
    expect(
      rows()
        .elements()
        .map(r =>
          [...r.querySelectorAll('img')].map(logo => logo.dataset['agent']),
        ),
    ).toEqual([['claude-code'], ['antigravity']]);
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
      .toHaveTextContent('BuildClaude Code · high3 nodes');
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

  it('opens an agent’s Instructions as they are, saying they are all it starts with', async () => {
    const {backend} = await openTab();

    await row('Build').click();

    await expect
      .element(instructions())
      .toHaveValue(backend.agents[0]!.instructions);
    await expect
      .element(
        page.getByText(
          'All that Build starts a task with. Each block is the whole text as it is then.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('textbox', {name: 'Role'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', {name: /^Preview/}))
      .not.toBeInTheDocument();
  });

  it('offers the four blocks and the task’s blanks, and puts one in where the cursor is', async () => {
    const {backend} = await openTab();

    await row('Build').click();
    const chips = (name: string) =>
      page
        .getByRole('group', {name})
        .getByRole('button')
        .elements()
        .map(b => b.textContent);
    expect(chips('Blocks')).toEqual([
      '{tukod}',
      '{project}',
      '{rules}',
      '{task}',
    ]);
    expect(chips('Blanks')).toEqual([
      '{task.key}',
      '{task.title}',
      '{task.type}',
      '{task.slug}',
      '{project.key}',
      '{project.name}',
    ]);
    await instructions().fill('You review .');
    await userEvent.keyboard('{ArrowLeft}');
    await page.getByRole('button', {name: 'Put in {task.key}'}).click();
    await expect.element(instructions()).toHaveValue('You review {task.key}.');
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() => backend.agents[0]!.instructions)
      .toBe('You review {task.key}.');
  });

  it('says the agent won’t see the project’s rules once {rules} is out, until it is back', async () => {
    await openTab();

    await row('Build').click();
    await expect.element(instructions()).toBeVisible();
    await expect.element(noRules()).not.toBeInTheDocument();
    await instructions().fill('{tukod}\n\n{task}');
    await expect
      .element(noRules())
      .toHaveTextContent('Build won’t see the project’s rules.');
    await page.getByRole('button', {name: 'Put in {rules}'}).click();

    await expect.element(noRules()).not.toBeInTheDocument();
  });

  it('starts a new agent with all four blocks', async () => {
    const {backend} = await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await expect.element(instructions()).toHaveValue(EVERY_BLOCK);
    await expect.element(noRules()).not.toBeInTheDocument();
    await page.getByRole('textbox', {name: 'Name'}).fill('Reviewer');
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect.element(row('Reviewer')).toBeVisible();
    expect(inputsOf(backend, 'workflows.agents.addAgent')).toEqual([
      {
        workflowId: backend.workflows[0]!.id,
        name: 'Reviewer',
        agent: 'claude-code',
        mode: null,
        model: null,
        effort: null,
        autoCompact: null,
        instructions: EVERY_BLOCK,
      },
    ]);
  });

  it('makes a blank agent when all of its instructions are deleted', async () => {
    const {backend} = await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Blank');
    await instructions().fill('');
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect.element(row('Blank')).toBeVisible();
    expect(backend.agents.at(-1)).toMatchObject({
      name: 'Blank',
      instructions: '',
    });
  });

  it('says why a blank name is refused', async () => {
    await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('button', {name: 'Add agent'}).click();

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('An agent needs a name.');
  });

  it('removes an agent from its menu', async () => {
    const {backend} = await openTab();
    const build = backend.agents[0]!.id;

    await row('Build').hover();
    await page.getByRole('button', {name: "Build's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove agent'}).click();

    await expect.element(row('Build')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.agents.removeAgent')).toEqual([
      {id: build},
    ]);
  });
});
