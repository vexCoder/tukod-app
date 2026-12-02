import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {useWorkflow} from '../../api/workflows';
import {TUKOD_LATER} from '../../utils/preview';
import {AgentsTab} from './AgentsTab';

function Tab({id, follow}: {id: string; follow?: number}) {
  const {data} = useWorkflow(id);
  return <AgentsTab whole={data} follow={follow ?? null} />;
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
const optionsOf = (group: string) =>
  page
    .getByRole('radiogroup', {name: group})
    .getByRole('radio')
    .elements()
    .map(e => e.textContent);
const checked = (group: string) =>
  page
    .getByRole('radiogroup', {name: group})
    .getByRole('radio')
    .elements()
    .filter(e => e.getAttribute('aria-checked') === 'true')
    .map(e => e.textContent);

async function choose(label: string, option: string) {
  await page.getByRole('combobox', {name: label}).click();
  await page.getByRole('option', {name: option, exact: true}).click();
  await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
}

/** Build's role, as the backend gives it to the agent. */
/** Build's role, as the Default workflow has it. */
const BUILD_INSTRUCTIONS =
  "You build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.";
const BUILD_ROLE =
  "## Your role as Build\nYou build work items: make the change, run its tests in the combined folder, and fix what fails until they pass. Follow the project's rules.";

describe('AgentsTab', () => {
  it('offers the coding agent’s own modes, models and efforts', async () => {
    await openTab();

    await row('Build').click();
    await page.getByRole('combobox', {name: 'Coding agent'}).click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Claude Code']);
    await page.getByRole('option', {name: 'Claude Code'}).click();
    await expect.element(page.getByRole('listbox')).not.toBeInTheDocument();
    expect(optionsOf('Mode')).toEqual(['Ask', 'Auto', 'Plan', 'Other']);
    expect(optionsOf('Effort')).toEqual(['Default', 'Low', 'Medium', 'High']);
    await page.getByRole('combobox', {name: 'Model'}).click();

    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(["Default · the coding agent's own", 'Opus', 'Sonnet', 'Haiku']);
  });

  it('opens an agent with its setup, and saves what changed, a default as none', async () => {
    const {backend} = await openTab();

    await row('Build').click();
    await expect
      .element(page.getByRole('radio', {name: 'Auto'}))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .element(page.getByRole('radio', {name: 'per item'}))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .element(page.getByRole('combobox', {name: 'Model'}))
      .toHaveTextContent("Default · the coding agent's own");
    await page.getByRole('radio', {name: 'High'}).click();
    await choose('Model', 'Opus');
    await page.getByRole('radio', {name: 'Ask'}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(rows().first())
      .toMatchTextContent(/^BuildClaude Code · ask · high · one per item/);
    const build = backend.agents[0]!;
    expect(inputsOf(backend, 'workflows.agents.updateAgent')).toEqual([
      {
        id: build.id,
        name: 'Build',
        agent: 'claude-code',
        scope: 'item',
        mode: 'default',
        model: 'opus',
        effort: 'high',
        instructions: build.instructions,
        forkFromAgentId: null,
      },
    ]);
  });

  it('picks a mode past Ask, Auto and Plan under Other', async () => {
    const {backend} = await openTab();

    await row('Build').click();
    await expect
      .element(page.getByRole('combobox', {name: 'Other mode'}))
      .not.toBeInTheDocument();
    await page.getByRole('radio', {name: 'Other'}).click();
    await expect
      .element(page.getByRole('combobox', {name: 'Other mode'}))
      .toHaveTextContent('Accept edits');
    await page.getByRole('combobox', {name: 'Other mode'}).click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['Accept edits', "Don't ask", 'Bypass permissions']);
    await page.getByRole('option', {name: "Don't ask"}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .element(rows().first())
      .toMatchTextContent(/^BuildClaude Code · don't ask · one per item/);
    expect(
      inputsOf(backend, 'workflows.agents.updateAgent').map(
        i => (i as {mode: unknown}).mode,
      ),
    ).toEqual(['dontAsk']);
  });

  it('opens an agent in another mode on Other, and one in its own default on none', async () => {
    const {backend} = await openTab(async b => {
      const id = b.workflows[0]!.id;
      await b.api.workflows.agents.addAgent({
        workflowId: id,
        name: 'Bold',
        mode: 'bypassPermissions',
      });
      await b.api.workflows.agents.addAgent({
        workflowId: id,
        name: 'Plain',
        mode: null,
      });
    });

    await row('Bold').click();
    expect(checked('Mode')).toEqual(['Other']);
    await expect
      .element(page.getByRole('combobox', {name: 'Other mode'}))
      .toHaveTextContent('Bypass permissions');
    await page.getByRole('button', {name: 'Cancel'}).click();
    await row('Plain').click();
    expect(checked('Mode')).toEqual([]);
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() =>
        inputsOf(backend, 'workflows.agents.updateAgent').map(
          i => (i as {mode: unknown}).mode,
        ),
      )
      .toEqual([null]);
  });

  it('starts another coding agent at its own defaults', async () => {
    const {backend} = await openTab(b =>
      b.api.workflows.agents.addAgent({
        workflowId: b.workflows[0]!.id,
        name: 'Gem',
        agent: 'gemini',
        mode: 'yolo',
        effort: 'max',
      }),
    );

    await row('Gem').click();
    await expect
      .element(page.getByRole('combobox', {name: 'Coding agent'}))
      .toHaveTextContent('gemini');
    expect(checked('Effort')).toEqual(['max']);
    await choose('Coding agent', 'Claude Code');
    expect(checked('Mode')).toEqual([]);
    expect(checked('Effort')).toEqual(['Default']);
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.agents.updateAgent'))
      .toEqual([
        expect.objectContaining({
          agent: 'claude-code',
          mode: null,
          model: null,
          effort: null,
        }),
      ]);
  });

  it('forks only from another agent of the same coding agent', async () => {
    const {backend} = await openTab(async b => {
      const id = b.workflows[0]!.id;
      await b.api.workflows.agents.addAgent({workflowId: id, name: 'Reviewer'});
      await b.api.workflows.agents.addAgent({
        workflowId: id,
        name: 'Gem',
        agent: 'gemini',
      });
    });

    await row('Reviewer').click();
    await page.getByRole('combobox', {name: 'Fork from'}).click();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(e => e.textContent),
    ).toEqual(['None · same coding agent only', 'Build']);
    await page.getByRole('option', {name: 'Build'}).click();
    await page.getByRole('button', {name: 'Save'}).click();

    await expect
      .poll(() =>
        inputsOf(backend, 'workflows.agents.updateAgent').map(
          i => (i as {forkFromAgentId: unknown}).forkFromAgentId,
        ),
      )
      .toEqual([backend.agents[0]!.id]);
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

  it('says an agent no Send goes to is told nothing yet', async () => {
    await openTab();

    await page.getByRole('button', {name: 'Add agent'}).click();
    await page.getByRole('textbox', {name: 'Name'}).fill('Reviewer');
    await page
      .getByRole('button', {
        name: 'Preview · what Reviewer starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'No Send goes to it yet'}))
      .toHaveTextContent(
        'No Send goes to it yetReviewer is told its instructions on the first Send to it. Pick it in a Send on the canvas to see them here.',
      );
  });

  it('previews what the followed work item’s agent is told, on a task’s board', async () => {
    let key = '';
    await renderComponent(async backend => {
      const {projectId} = withProject(backend);
      const task = await backend.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      });
      key = (await backend.api.tasks.getTask({id: task.id}))!.key;
      await backend.api.tasks.workItems.addWorkItem({
        taskId: task.id,
        title: 'Users table',
      });
      const board = backend.workflows.find(w => w.taskId === task.id)!;
      return <Tab id={board.id} follow={1} />;
    });

    await row('Build').click();
    await page
      .getByRole('button', {
        name: 'Preview · what Build starts with',
      })
      .click();

    await expect
      .element(page.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(
        `tukod · alwaysYou are Build, an agent in tukod, on ${key}.`,
      );
    await expect
      .element(page.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(`Build · Role${BUILD_ROLE}`, {
        normalizeWhitespace: false,
      });
    // Only its two parts: tukod's and its role, no message.
    expect(
      page
        .getByRole('group', {name: 'Preview · what Build starts with'})
        .getByRole('region')
        .elements()
        .map(e => e.getAttribute('aria-label')),
    ).toEqual(['tukod · always', 'Build · Role']);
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

    await row('Build').hover();
    await page.getByRole('button', {name: "Build's actions"}).click();
    await page.getByRole('menuitem', {name: 'Remove agent'}).click();

    await expect.element(row('Build')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.agents.removeAgent')).toHaveLength(1);
  });
});
