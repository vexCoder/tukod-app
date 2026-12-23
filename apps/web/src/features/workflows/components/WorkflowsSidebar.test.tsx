import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
import {withProject} from '@/testing/render-app';
import {renderComponent} from '@/testing/render-component';
import {usePalette} from '../stores/palette';
import {WorkflowsSidebar} from './WorkflowsSidebar';

const sidebar = () => page.getByRole('navigation', {name: 'Workflows pages'});
const link = (name: string) => sidebar().getByRole('link', {name, exact: true});
const palette = () => sidebar().getByRole('region', {name: 'Nodes'});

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
  // The Default workflow's 14 nodes.
  await expect.element(link('Default, 14')).toBeVisible();
  return mounted;
}

/** The links shown open, as the open one is filled. */
const opened = () =>
  sidebar()
    .getByRole('link')
    .elements()
    .filter(l => l.querySelector('[data-open-fill]'))
    .map(l => l.getAttribute('aria-label'));

afterEach(() => usePalette.setState({add: null}));

describe('WorkflowsSidebar', () => {
  it('lists the saved workflows, each with its count of nodes, the open one marked', async () => {
    await openSidebar(b =>
      b.api.workflows.createWorkflow({name: 'Review heavy'}),
    );

    // A new one has none: only its two columns.
    await expect.element(link('Review heavy, 0')).toBeVisible();
    await expect.poll(opened).toEqual(['Default, 14']);
  });

  it('then offers the node palette, kind by kind', async () => {
    await openSidebar();

    expect(
      palette()
        .getByRole('group')
        .elements()
        .map(g => g.getAttribute('aria-label')),
    ).toEqual(['Events', 'Checks', 'Actions']);
    expect(
      palette()
        .getByRole('group', {name: 'Actions'})
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Send', 'Move', 'Block', 'Reset']);
    expect(
      palette()
        .getByRole('button', {name: 'Reset'})
        .element()
        .querySelector('svg')!.classList,
    ).toContain('lucide-eraser');
    await expect
      .element(palette().getByText('tell an agent, move, block'))
      .toBeVisible();
  });

  it('adds a node clicked in the palette to the workflow open', async () => {
    await openSidebar();
    const add = vi.fn<(type: string) => void>();
    usePalette.setState({add});

    await palette().getByRole('button', {name: 'Column has room?'}).click();

    expect(add.mock.calls).toEqual([['column_has_room']]);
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

  describe('a workflow’s menu', () => {
    const menuOf = async (name: string) => {
      await link(name).hover();
      await page
        .getByRole('button', {name: `${name.split(',')[0]}'s actions`})
        .click();
    };
    const pick = (name: string) => page.getByRole('menuitem', {name}).click();
    const inputsOf = (backend: FakeBackend, path: string) =>
      backend.calls.filter(c => c.path === path).map(c => c.input);
    const withReview = (b: FakeBackend) =>
      b.api.workflows.createWorkflow({name: 'Review heavy'});

    it('is the same on its … and on a right-click: Rename, Duplicate, Delete', async () => {
      await openSidebar(withReview);
      const items = () =>
        page
          .getByRole('menuitem')
          .elements()
          .map(i => i.textContent);

      await menuOf('Review heavy, 0');
      await expect.poll(items).toEqual(['Rename…', 'Duplicate', 'Delete…']);
      await userEvent.keyboard('{Escape}');
      await expect.poll(items).toEqual([]);
      await link('Default, 14').click({button: 'right'});

      await expect.poll(items).toEqual(['Rename…', 'Duplicate', 'Delete…']);
    });

    it('renames the one it is on, not the one open', async () => {
      const {backend} = await openSidebar(withReview);
      const {id} = backend.workflows[1]!;

      await menuOf('Review heavy, 0');
      await pick('Rename…');
      const dialog = page.getByRole('dialog', {name: 'Rename workflow'});
      const name = dialog.getByRole('textbox', {name: 'Name'});
      await expect.element(name).toHaveValue('Review heavy');
      await name.fill('Shipping');
      await dialog.getByRole('button', {name: 'Rename'}).click();

      await expect.element(link('Shipping, 0')).toBeVisible();
      expect(inputsOf(backend, 'workflows.renameWorkflow')).toEqual([
        {id, name: 'Shipping'},
      ]);
      await expect.element(dialog).not.toBeInTheDocument();
    });

    it('duplicates it and opens the copy', async () => {
      const {backend, history} = await openSidebar();

      await menuOf('Default, 14');
      await pick('Duplicate');

      await expect.poll(opened).toEqual(['Default copy, 14']);
      expect(history.location.pathname).toBe(
        `/workflows/${backend.workflows[1]!.id}`,
      );
    });

    it('deletes another after asking, staying on the one open', async () => {
      const {backend, history} = await openSidebar(withReview);
      const {id} = backend.workflows[1]!;
      const at = history.location.pathname;

      await menuOf('Review heavy, 0');
      await pick('Delete…');
      await page
        .getByRole('alertdialog', {name: 'Delete Review heavy?'})
        .getByRole('button', {name: 'Delete workflow'})
        .click();

      await expect.element(link('Review heavy, 0')).not.toBeInTheDocument();
      expect(inputsOf(backend, 'workflows.removeWorkflow')).toEqual([{id}]);
      expect(history.location.pathname).toBe(at);
      await expect
        .element(page.getByRole('alertdialog'))
        .not.toBeInTheDocument();
    });

    it('leaves the one open once it is deleted', async () => {
      const {history} = await openSidebar(withReview, b => b.workflows[1]!.id);

      await menuOf('Review heavy, 0');
      await pick('Delete…');
      await page.getByRole('button', {name: 'Delete workflow'}).click();

      await expect.poll(() => history.location.pathname).toBe('/workflows');
    });

    it('says why one projects run on can’t be deleted', async () => {
      await openSidebar(async b => {
        withProject(b);
        await withReview(b);
      });

      await menuOf('Default, 14');
      await pick('Delete…');
      await page.getByRole('button', {name: 'Delete workflow'}).click();

      await expect
        .element(page.getByRole('alert'))
        .toHaveTextContent(
          '1 project runs on this workflow. Put it on another one first.',
        );
    });

    it('can’t delete the last one', async () => {
      await openSidebar();

      await menuOf('Default, 14');

      await expect
        .element(page.getByRole('menuitem', {name: 'Delete…'}))
        .toHaveAttribute('aria-disabled', 'true');
    });
  });
});
