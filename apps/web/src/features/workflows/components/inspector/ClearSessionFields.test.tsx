import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useNodeTypes, useUpdateNode, useWorkflow} from '../../api/workflows';
import {ClearSessionFields} from './ClearSessionFields';

/** A Clear session's fields in a workflow, saving each change through the editor's own hook. */
function Fields({workflowId, nodeId}: {workflowId: string; nodeId: string}) {
  const {data: whole} = useWorkflow(workflowId);
  const {data: types} = useNodeTypes();
  const update = useUpdateNode(whole.workflow);
  const node = whole.nodes.find(n => n.id === nodeId)!;
  return (
    <div className="w-300">
      <ClearSessionFields
        node={node}
        whole={whole}
        types={types}
        follow={null}
        onConfig={config => update.mutateAsync({id: node.id, config})}
      />
    </div>
  );
}

/**
 * A Clear session on the saved Default workflow, which also has the
 * Reviewer, one per task in plan mode; set to `agent`'s by name, or none.
 */
async function openFields(agent: string | null) {
  let nodeId = '';
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const workflowId = backend.workflows[0]!.id;
    await backend.api.workflows.agents.addAgent({
      workflowId,
      name: 'Reviewer',
      mode: 'plan',
      scope: 'task',
    });
    const agentId =
      agent === null
        ? null
        : backend.agents.find(
            a => a.workflowId === workflowId && a.name === agent,
          )!.id;
    const node = await backend.api.workflows.nodes.addNode({
      workflowId,
      type: 'clear_session',
      config: {agentId},
      x: 0,
      y: 0,
    });
    nodeId = node.id;
    return <Fields workflowId={workflowId} nodeId={node.id} />;
  });
  return {...mounted, nodeId};
}

const agentSelect = () => page.getByRole('combobox', {name: 'Agent'});
const RED = 'rgb(229, 83, 75)';

describe('a Clear session’s fields', () => {
  it('says a per-task agent’s conversation ends for the whole task, and what the next Send starts it on', async () => {
    await openFields('Reviewer');

    await expect.element(agentSelect()).toHaveTextContent('Reviewer');
    await expect
      .element(page.getByText('Claude Code · plan · one per task'))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          "Reviewer is one per task, so this ends its conversation for the whole task. For an agent that's one per item, it ends that item's conversation only.",
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        "ThenThe item goes on along its arrow. The Send after it starts the Reviewer on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.",
      );
    expect(
      getComputedStyle(agentSelect().element()).borderBottomColor,
    ).not.toBe(RED);
  });

  it('asks for an agent over a red underline until one is picked, then saves it', async () => {
    const {backend, nodeId} = await openFields(null);

    await expect.element(agentSelect()).toHaveTextContent('Pick an agent');
    expect(getComputedStyle(agentSelect().element()).borderBottomColor).toBe(
      RED,
    );
    await agentSelect().click();
    await page.getByRole('option', {name: 'Build'}).click();

    await expect.element(agentSelect()).toHaveTextContent('Build');
    await expect
      .element(
        page.getByText(
          "Build is one per item, so this ends that item's conversation only. For an agent that's one per task, it ends its conversation for the whole task.",
        ),
      )
      .toBeVisible();
    expect(
      backend.calls
        .filter(c => c.path === 'workflows.nodes.updateNode')
        .map(c => c.input),
    ).toEqual([
      {
        id: nodeId,
        config: {
          agentId: backend.agents.find(a => a.name === 'Build')!.id,
        },
      },
    ]);
  });
});
