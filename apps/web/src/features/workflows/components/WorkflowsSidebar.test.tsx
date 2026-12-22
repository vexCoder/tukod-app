import {afterEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import type {FakeBackend} from '@/testing/fake-backend';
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
  // The Default workflow's 15 nodes.
  await expect.element(link('Default, 15')).toBeVisible();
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
    await expect.poll(opened).toEqual(['Default, 15']);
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
    ).toEqual(['Send', 'Move', 'Block the move', 'Start a new conversation']);
    expect(
      palette()
        .getByRole('button', {name: 'Start a new conversation'})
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

    await palette().getByRole('button', {name: 'Room in the column?'}).click();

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
});
