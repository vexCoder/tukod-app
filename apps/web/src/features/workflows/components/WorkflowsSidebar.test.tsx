import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {WorkflowsSidebar} from './WorkflowsSidebar';

const sidebar = () => page.getByRole('navigation', {name: 'Workflows pages'});
const link = (name: string) => sidebar().getByRole('link', {name, exact: true});

/** The sidebar with `open` open, once `seed` has filled the backend. */
async function openSidebar(
  seed?: (backend: FakeBackend) => Promise<unknown>,
  open: (backend: FakeBackend) => string = b => b.workflows[0]!.id,
) {
  const mounted = await renderComponent(async backend => {
    await seed?.(backend);
    return {
      ui: <WorkflowsSidebar />,
      route: '/workflows/$workflowId',
      path: `/workflows/${open(backend)}`,
    };
  });
  await expect.element(link('Default, 4')).toBeVisible();
  return mounted;
}

/** linkhq's task `Google auth`, whose board is a copy of Default. */
async function withTask(backend: FakeBackend) {
  const {projectId} = withProject(backend);
  return backend.api.tasks.createTask({
    projectId,
    title: 'Google auth',
    type: 'feat',
  });
}

/** The links shown open, as the open one is filled. */
const opened = () =>
  sidebar()
    .getByRole('link')
    .elements()
    .filter(link => link.querySelector('[data-open-fill]'))
    .map(link => link.getAttribute('aria-label'));

/** The sections' names, top to bottom. */
const sections = () =>
  sidebar()
    .getByRole('button')
    .elements()
    .filter(button => button.hasAttribute('aria-expanded'))
    .map(button => button.textContent);

describe('WorkflowsSidebar', () => {
  it('lists the saved workflows, each with its columns, the open one marked', async () => {
    await openSidebar(async b => {
      const made = await b.api.workflows.createWorkflow({name: 'Review heavy'});
      await b.api.workflows.columns.addColumn({
        workflowId: made.id,
        name: 'Checks',
        x: 0,
        y: 0,
      });
    });

    await expect.element(link('Review heavy, 1')).toBeVisible();
    await expect.poll(opened).toEqual(['Default, 4']);
  });

  it('lists no task boards while no task has one', async () => {
    await openSidebar();

    expect(sections()).toEqual(['Saved']);
  });

  it('lists the active tasks’ boards after the saved ones, the open one marked', async () => {
    await openSidebar(
      withTask,
      b => b.workflows.find(w => w.taskId !== null)!.id,
    );

    await expect.poll(opened).toEqual(['LIN-1 Google auth, 4']);
    expect(sections()).toEqual(['Saved', 'Task boards']);
  });

  it('makes a new workflow by its name, and opens it', async () => {
    const {backend, history} = await openSidebar();

    await sidebar().getByRole('button', {name: 'New workflow'}).click();
    const dialog = page.getByRole('dialog', {name: 'New workflow'});
    await dialog.getByRole('textbox', {name: 'Name'}).fill('Review heavy');
    await dialog.getByRole('button', {name: 'Add workflow'}).click();

    await expect.element(dialog).not.toBeInTheDocument();
    const made = backend.workflows.find(w => w.name === 'Review heavy')!;
    expect(history.location.pathname).toBe(`/workflows/${made.id}`);
    await expect.poll(opened).toEqual(['Review heavy, 0']);
    expect(
      backend.calls.filter(c => c.path === 'workflows.createWorkflow'),
    ).toEqual([
      {path: 'workflows.createWorkflow', input: {name: 'Review heavy'}},
    ]);
  });

  it('makes nothing when the new workflow is given up', async () => {
    const {backend, history} = await openSidebar();
    const was = history.location.pathname;

    await sidebar().getByRole('button', {name: 'New workflow'}).click();
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect
      .element(page.getByRole('dialog', {name: 'New workflow'}))
      .not.toBeInTheDocument();
    expect(history.location.pathname).toBe(was);
    expect(
      backend.calls.filter(c => c.path === 'workflows.createWorkflow'),
    ).toEqual([]);
  });
});
