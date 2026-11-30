import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import type {Column, Workflow} from '@/lib/api';
import type {FakeBackend} from '@/testing/fake-backend';
import {renderComponent} from '@/testing/render-component';
import type {Picked} from '../utils/canvas';
import {useWorkflow} from '../api/workflows';
import {ColumnFields} from './ColumnFields';

const field = (label: string) =>
  page.getByRole('region', {name: label, exact: true});

/** The inputs of every call to this procedure, in order. */
const inputsOf = (backend: FakeBackend, path: string) =>
  backend.calls.filter(c => c.path === path).map(c => c.input);

/**
 * The fields of the Default workflow's column called `name`, as `seed`
 * leaves the backend once the workflow is read.
 */
async function openColumn(
  name: string,
  {
    seed,
  }: {
    seed?: (backend: FakeBackend, whole: Workflow) => Promise<unknown>;
  } = {},
) {
  const onPick = vi.fn<(picked: Picked) => void>();
  let whole = {} as Workflow;
  let column = {} as Column;
  const mounted = await renderComponent(async backend => {
    const workflow = backend.workflows.find(w => w.name === 'Default')!;
    whole = await backend.api.workflows.getWorkflow({id: workflow.id});
    column = whole.columns.find(c => c.name === name)!;
    await seed?.(backend, whole);
    return (
      <Live workflowId={workflow.id} columnId={column.id} onPick={onPick} />
    );
  });
  await expect.element(field('Colour')).toBeVisible();
  return {...mounted, onPick, whole, column};
}

/** The column's fields fed from the cache, as the workflow editor feeds them. */
function Live({
  workflowId,
  columnId,
  onPick,
}: {
  workflowId: string;
  columnId: string;
  onPick: (picked: Picked) => void;
}) {
  const {data: whole} = useWorkflow(workflowId);
  const column = whole.columns.find(c => c.id === columnId)!;
  return <ColumnFields column={column} whole={whole} onPick={onPick} />;
}

describe('ColumnFields', () => {
  it('shows what Claude Code is told, can do and works in, for a column it works', async () => {
    await openColumn('Review');

    await expect
      .element(page.getByRole('textbox', {name: 'Prompt'}))
      .toHaveValue('Review this work item.');
    await expect
      .element(page.getByRole('checkbox', {name: 'Edit code and run commands'}))
      .not.toBeChecked();
    await expect
      .element(page.getByRole('radio', {name: 'One this column keeps for it'}))
      .toBeChecked();
  });

  it('asks nothing of Claude Code for a column you work', async () => {
    await openColumn('Todo');

    await expect.element(page.getByRole('radio', {name: 'You'})).toBeChecked();
    await expect
      .element(page.getByRole('radio', {name: 'Not started'}))
      .toBeChecked();
    await expect
      .element(page.getByRole('textbox', {name: 'Prompt'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('checkbox', {name: 'Edit code and run commands'}))
      .not.toBeInTheDocument();
    await expect.element(field('Works in')).not.toBeInTheDocument();
  });

  it('saves the prompt as you leave it, only when it changed', async () => {
    const {backend, column} = await openColumn('In progress');
    const prompt = page.getByRole('textbox', {name: 'Prompt'});

    await prompt.click();
    await userEvent.tab();
    await prompt.fill('Do this work item.');
    await userEvent.tab();
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([]);
    await prompt.fill('Build it.');
    await userEvent.tab();

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([{id: column.id, prompt: 'Build it.'}]);
  });

  it('saves a change to who works it at once, by itself', async () => {
    const {backend, column} = await openColumn('Todo');

    await page.getByRole('radio', {name: 'Claude Code'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([{id: column.id, kind: 'agent'}]);
  });

  it('saves the actions as they arrive and as they leave, each in its own list', async () => {
    const {backend, column} = await openColumn('Review');

    const arrives = field('When a work item arrives');
    await arrives
      .getByRole('button', {name: 'Approve, or tell the agent'})
      .click();
    await arrives.getByRole('button', {name: 'Add'}).click();
    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([{id: column.id, onEnter: [{type: 'approve'}]}]);
    const leaves = field('When it leaves');
    await leaves
      .getByRole('button', {name: 'Run a check, approve, or tell the agent'})
      .click();
    await leaves.getByRole('textbox', {name: 'Command'}).fill('vp test');
    await leaves.getByRole('button', {name: 'Add'}).click();

    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toEqual([
        {id: column.id, onEnter: [{type: 'approve'}]},
        {id: column.id, onLeave: [{type: 'run_check', command: 'vp test'}]},
      ]);
  });

  it('lists its ways out, each to its column and when, and opens one', async () => {
    const {onPick, whole} = await openColumn('Review');
    const approve = whole.transitions.find(t => t.name === 'Approve')!;

    await expect
      .element(field('Ways out'))
      .toHaveTextContent(
        'Ways outApproveDonewhen you move itChanges requestedIn progresswhen you move it',
      );
    await field('Ways out')
      .getByRole('button', {name: /^Approve/})
      .click();

    expect(onPick.mock.calls).toEqual([[{kind: 'transition', id: approve.id}]]);
  });

  it('says how to add a way out while it has none', async () => {
    await openColumn('Done');

    await expect
      .element(field('Ways out'))
      .toHaveTextContent(
        'Ways outNone yet. Drag from a handle to another column to add one.',
      );
  });

  it('shows a change at once, before the backend has saved it', async () => {
    const {backend} = await openColumn('Review');
    const columns = backend.api.workflows.columns;
    const update = columns.updateColumn;
    let save = () => {};
    // The save waits until let go.
    columns.updateColumn = async input => {
      await new Promise<void>(resolve => {
        save = resolve;
      });
      return update(input);
    };

    await page.getByRole('radio', {name: 'teal'}).click();

    await expect.element(page.getByRole('radio', {name: 'teal'})).toBeChecked();
    save();
    await expect
      .poll(() => inputsOf(backend, 'workflows.columns.updateColumn'))
      .toHaveLength(1);
    await expect.element(page.getByRole('radio', {name: 'teal'})).toBeChecked();
  });

  it('shows why a change is refused, and clears it once one is saved', async () => {
    const {backend, column} = await openColumn('Review');
    const columns = backend.api.workflows.columns;
    const update = columns.updateColumn;
    // The column is gone for the first change, as if removed meanwhile. The
    // refusal comes back on a later task, as the desktop app's IPC answers.
    columns.updateColumn = async input => {
      columns.updateColumn = update;
      await new Promise(resolve => setTimeout(resolve, 0));
      throw new Error(`The workflow has no column "${input.id}".`);
    };

    await page.getByRole('radio', {name: 'teal'}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent(`The workflow has no column "${column.id}".`);
    // The refused colour goes back to the one saved.
    await expect
      .element(page.getByRole('radio', {name: 'indigo'}))
      .toBeChecked();
    await page.getByRole('radio', {name: 'Done'}).click();

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    expect(inputsOf(backend, 'workflows.columns.updateColumn')).toEqual([
      {id: column.id, category: 'done'},
    ]);
  });
});
