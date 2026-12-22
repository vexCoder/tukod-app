import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {WorkflowEditor} from './WorkflowEditor';

const remove = () =>
  page
    .getByRole('toolbar', {name: 'Workflow'})
    .getByRole('button', {name: 'Remove'});

/** Default's editor, once `seed` has filled the backend. */
async function openDefault(seed?: (backend: FakeBackend) => Promise<unknown>) {
  return renderComponent(async backend => {
    await seed?.(backend);
    const id = backend.workflows[0]!.id;
    return {
      ui: <WorkflowEditor workflowId={id} />,
      route: '/workflows/$workflowId',
      path: `/workflows/${id}`,
    };
  });
}

describe('WorkflowEditor', () => {
  it('says how many projects use the workflow', async () => {
    await openDefault(async b => {
      const {projectId} = withProject(b);
      await b.api.tasks.board.getBoard({projectId});
    });

    await expect
      .element(page.getByText('workflow · used by 1 project', {exact: true}))
      .toBeVisible();
  });

  it("can't remove the only saved workflow", async () => {
    await openDefault();

    await expect.element(remove()).toBeDisabled();
  });

  it('removes a workflow while another is saved', async () => {
    await openDefault(b =>
      b.api.workflows.createWorkflow({name: 'Review heavy'}),
    );

    await expect.element(remove()).toBeEnabled();
  });

  it('shows what a chat changed in the workflow open', async () => {
    const {backend} = await openDefault();
    await expect.element(page.getByText('Default').first()).toBeVisible();

    const [saved] = backend.workflows;
    saved!.name = 'Shipping';
    backend.workflowChanged(saved!.id);

    await expect.element(page.getByText('Shipping').first()).toBeVisible();
  });
});
