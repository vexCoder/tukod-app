import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {WorkflowNode} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useNodeTypes, useUpdateNode, useWorkflow} from '../../api/workflows';
import {NO_MESSAGE, TUKOD_LATER} from '../../utils/preview';
import {SendFields} from './SendFields';

/** A Send's fields in a workflow, saving each change through the editor's own hook. */
function Fields({workflowId, nodeId}: {workflowId: string; nodeId: string}) {
  const {data: whole} = useWorkflow(workflowId);
  const {data: types} = useNodeTypes();
  const update = useUpdateNode(whole.workflow);
  const node = whole.nodes.find(n => n.id === nodeId)!;
  return (
    <div className="w-300">
      <SendFields
        node={node}
        whole={whole}
        types={types}
        onConfig={config => update.mutateAsync({id: node.id, config})}
      />
    </div>
  );
}

/** The nodes of the Default workflow that tell an agent something. */
const TELLS = {
  /** Hands an approved task over: to Build. */
  send: (n: WorkflowNode) => n.type === 'send' && n.config.to === 'agent',
  /** Passes a comment on: to the column's agent. */
  column: (n: WorkflowNode) => n.type === 'send' && n.config.to === 'column',
  work: (n: WorkflowNode) => n.type === 'do_work_items',
};

/** The fields of one of the saved Default workflow's nodes, its Send to Build unless `which` says. */
async function onSaved({
  which = 'send',
  seed,
}: {
  which?: keyof typeof TELLS;
  seed?: (backend: FakeBackend) => Promise<unknown>;
} = {}) {
  let nodeId = '';
  const mounted = await renderComponent(async backend => {
    await seed?.(backend);
    const workflowId = backend.workflows[0]!.id;
    nodeId = backend.nodes.find(
      n => n.workflowId === workflowId && TELLS[which](n),
    )!.id;
    return <Fields workflowId={workflowId} nodeId={nodeId} />;
  });
  return {...mounted, nodeId};
}

const preview = (title: string) => page.getByRole('group', {name: title});
const part = (label: string) => page.getByRole('region', {name: label});
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/** Build's role, as the backend gives it to the agent. */
const BUILD_ROLE =
  "## Your role as Build\nYou build the task's work items. Follow the project's rules, about testing too: run what they say to run, and nothing they say not to.";
/** What the Default tells Build once a task is approved. */
const HAND_OVER =
  "The person approved {task.key}. Commit its changes and hand them over the way the project's rules say. If they don't say how, commit them on a new branch named {task.type}/{task.slug} and leave it there. The task's folder is deleted once you are done, so nothing may be left only in it.";

const blocks = () =>
  page
    .getByRole('group', {name: 'Blocks'})
    .getByRole('button')
    .elements()
    .map(b => b.textContent);
const agentSelect = () => page.getByRole('combobox', {name: 'Agent'});

describe('a Send’s fields', () => {
  it('picks its agent, saying how that agent is set up in its coding agent’s words', async () => {
    const {backend, nodeId} = await onSaved({
      seed: b =>
        b.api.workflows.agents.addAgent({
          workflowId: b.workflows[0]!.id,
          name: 'Reviewer',
          mode: 'plan',
          effort: 'high',
        }),
    });

    await expect
      .element(page.getByRole('combobox', {name: 'Agent'}))
      .toHaveTextContent('Build');
    await expect.element(page.getByText('Claude Code · auto')).toBeVisible();
    await page.getByRole('combobox', {name: 'Agent'}).click();
    await page.getByRole('option', {name: 'Reviewer'}).click();

    await expect
      .element(page.getByText('Claude Code · plan · high'))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'Agents are named and set up in the Agents tab. Reviewer starts working on the first message to it.',
        ),
      )
      .toBeVisible();
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {
        id: nodeId,
        config: {agentId: backend.agents.at(-1)!.id},
      },
    ]);
  });

  it('previews a saved workflow’s Send as written: no tukod part yet, the role, and the message unfilled', async () => {
    await onSaved();

    const shown = preview('Preview · as written');
    await expect
      .element(shown.getByRole('region', {name: 'tukod · always'}))
      .toHaveTextContent(`tukod · always${TUKOD_LATER}`);
    await expect
      .element(shown.getByRole('region', {name: 'Build · Role'}))
      .toHaveTextContent(`Build · Role${BUILD_ROLE}`, {
        normalizeWhitespace: false,
      });
    await expect
      .element(shown.getByRole('region', {name: 'This message'}))
      .toHaveTextContent(`This message${HAND_OVER}`, {
        normalizeWhitespace: false,
      });
  });

  it('offers the project, its rules and the task as blocks, not a work item, and says what a block is', async () => {
    await onSaved();

    expect(blocks()).toEqual(['{project}', '{rules}', '{task}']);
    await expect
      .element(
        page.getByText(
          'A block is the whole current text, filled in when it runs. The message is exactly what Build gets: leave the blocks out for a clean slate.',
        ),
      )
      .toBeVisible();
  });

  it('saves its message once you leave it, and previews what was saved', async () => {
    const {backend, nodeId: id} = await onSaved();
    const box = page.getByRole('textbox', {name: 'Message'});

    await box.fill('');
    await userEvent.tab();
    await expect
      .element(part('This message'))
      .toHaveTextContent(`This message${NO_MESSAGE}`);
    await box.fill('Look at {task.title}');
    await userEvent.tab();

    await expect
      .element(part('This message'))
      .toHaveTextContent('This messageLook at {task.title}');
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {id, config: {text: ''}},
      {id, config: {text: 'Look at {task.title}'}},
    ]);
  });

  it('goes to the column’s agent instead of one picked, saying where that is set', async () => {
    const {backend, nodeId} = await onSaved();

    await page.getByRole('radio', {name: 'The column’s agent'}).click();

    await expect.element(agentSelect()).not.toBeInTheDocument();
    await expect
      .element(
        page.getByText(
          'Each column’s agent is picked in the Columns tab. After On comment added, an agent named with an @ gets it instead.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        "ThenNothing is wired after this Send: the task stays where it is while the column's agent works.",
      );
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {id: nodeId, config: {to: 'column'}},
    ]);
  });

  it('previews no role for the column’s agent, which changes with the column, and picks one once it goes to one', async () => {
    const {backend, nodeId} = await onSaved({which: 'column'});

    await expect
      .element(page.getByRole('radio', {name: 'The column’s agent'}))
      .toHaveAttribute('aria-checked', 'true');
    await expect
      .poll(() =>
        preview('Preview · as written')
          .getByRole('region')
          .elements()
          .map(r => r.getAttribute('aria-label')),
      )
      .toEqual(['tukod · always', 'This message']);
    await page.getByRole('radio', {name: 'An agent'}).click();
    await expect.element(agentSelect()).toHaveTextContent('Pick an agent');
    await agentSelect().click();
    await page.getByRole('option', {name: 'Build'}).click();

    await expect.element(agentSelect()).toHaveTextContent('Build');
    expect(inputsOf(backend, 'workflows.nodes.updateNode')).toEqual([
      {id: nodeId, config: {to: 'agent'}},
      {
        id: nodeId,
        config: {agentId: backend.agents.find(a => a.name === 'Build')!.id},
      },
    ]);
  });

  it('offers what a comment gives as a blank after On comment added', async () => {
    await onSaved({which: 'column'});

    await expect
      .element(page.getByRole('button', {name: 'Put in {comment}'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'Put in {item.title}'}))
      .not.toBeInTheDocument();
  });
});

describe('a Do work items’ fields', () => {
  it('goes to an agent picked, never the column’s, once for each work item', async () => {
    await onSaved({which: 'work'});

    await expect.element(agentSelect()).toHaveTextContent('Build');
    await expect.element(page.getByRole('radio')).not.toBeInTheDocument();
    await expect
      .element(
        page.getByText(
          'Said once for each work item, as it is started. A block is the whole current text, filled in when it runs. The message is exactly what Build gets: leave the blocks out for a clean slate.',
        ),
      )
      .toBeVisible();
  });

  it('offers the work item too, as a block and as blanks', async () => {
    await onSaved({which: 'work'});

    expect(blocks()).toEqual(['{project}', '{rules}', '{task}', '{item}']);
    await expect
      .element(page.getByRole('button', {name: 'Put in {item.title}'}))
      .toBeVisible();
  });

  it('says the task goes on once they are all done', async () => {
    await onSaved({which: 'work'});

    await expect
      .element(page.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        'ThenOnce all its work items are done, the task goes on along its arrow to Move.',
      );
  });
});
