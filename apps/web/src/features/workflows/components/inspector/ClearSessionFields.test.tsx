import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import {useNodeTypes, useUpdateNode, useWorkflow} from '../../api/workflows';
import {ClearSessionFields} from './ClearSessionFields';

/** A Start a new conversation's fields in a workflow, saving each change through the editor's own hook. */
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
        onConfig={config => update.mutateAsync({id: node.id, config})}
      />
    </div>
  );
}

/**
 * A Start a new conversation on the saved Default workflow, which also has the
 * Reviewer, in plan mode; set to `agent`'s by name, or none.
 */
async function openFields(agent: string | null) {
  let nodeId = '';
  const mounted = await renderComponent(async (backend: FakeBackend) => {
    const workflowId = backend.workflows[0]!.id;
    await backend.api.workflows.agents.addAgent({
      workflowId,
      name: 'Reviewer',
      mode: 'plan',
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

describe('a Start a new conversation’s fields', () => {
  it('says the agent’s conversation for the task ends, and what its next message starts with', async () => {
    await openFields('Reviewer');

    await expect.element(agentSelect()).toHaveTextContent('Reviewer');
    await expect.element(page.getByText('Claude Code · plan')).toBeVisible();
    await expect
      .element(
        page.getByText(
          'Reviewer has one conversation for the whole task. This ends it.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('region', {name: 'Then'}))
      .toHaveTextContent(
        'ThenThe task goes on along its arrow. The next message to Reviewer starts a new conversation: its instructions and that message, nothing from before.',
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
          'Build has one conversation for the whole task. This ends it.',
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
