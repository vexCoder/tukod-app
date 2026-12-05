import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {usePlaces} from '@/stores/places';
import {renderApp, renderAppAfter, withProject} from '@/testing/render-app';

describe('the workflows with none saved', () => {
  it('says so, and how to make one', async () => {
    await renderApp('/workflows', b => {
      b.workflows.splice(0);
      b.columns.splice(0);
      b.agents.splice(0);
      b.nodes.splice(0);
      b.wires.splice(0);
    });

    await expect
      .element(page.getByRole('heading', {name: 'No saved workflows'}))
      .toBeVisible();
    await expect
      .element(page.getByText(/Make one with New workflow, the \+ at the top/))
      .toBeVisible();
  });
});

describe('the app’s own pages', () => {
  it('keep the last project’s chat in reach on the workflows', async () => {
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      // It was open last time.
      usePlaces.getState().setLastProject(projectId);
      return Promise.resolve('/workflows');
    });

    await page.getByRole('button', {name: 'Chat'}).click();
    await expect
      .element(page.getByRole('complementary', {name: 'Chat'}))
      .toBeVisible();
  });

  it('show the settings with their own sidebar and no chat', async () => {
    await renderApp('/', b => withProject(b));
    // Opening the app opens the project, which becomes the last one.
    await expect
      .element(page.getByRole('navigation', {name: 'linkhq pages'}))
      .toBeVisible();

    await page.getByRole('link', {name: 'Settings'}).click();

    await expect
      .element(page.getByRole('navigation', {name: 'Settings pages'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('navigation', {name: 'linkhq pages'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', {name: 'Chat'}))
      .not.toBeInTheDocument();
  });
});

describe('a work item the task has no number for', () => {
  it('says so on the page, rather than breaking', async () => {
    let path = '';
    await renderAppAfter(async b => {
      const {projectId} = withProject(b);
      const task = await b.api.tasks.createTask({
        projectId,
        title: 'Google auth',
        type: 'feat',
      });
      path = `/projects/${projectId}/tasks/${task.id}/items/99`;
      return path;
    });

    await expect
      .element(page.getByRole('heading', {name: 'LIN-1 has no W99'}))
      .toBeVisible();
    expect(page.getByText('Something went wrong').elements()).toHaveLength(0);
  });
});
