import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {renderComponent} from '@/testing/render-component';
import {useBoard} from '../../api/board';
import {addItem, callsTo, type Seeded, seedTask} from '../../testing/seed';
import {WorkflowPicker, type WorkflowPickerProps} from './WorkflowPicker';

/** The picker as the board has it: on the workflow the project uses now. */
function Picker({projectId, onError}: Omit<WorkflowPickerProps, 'value'>) {
  const {data: board} = useBoard(projectId);
  return (
    <WorkflowPicker
      projectId={projectId}
      value={board?.workflow.id ?? null}
      onError={onError}
    />
  );
}

/** The picker of a project on Default, or on none, with Two agents saved too. */
async function mountPicker({none = false}: {none?: boolean} = {}) {
  const onError = vi.fn<(message: string | null) => void>();
  let seeded!: Seeded;
  let ids = {current: '', other: ''};
  const mounted = await renderComponent(async b => {
    seeded = await seedTask(b);
    await addItem(b, seeded, 'Google OAuth client');
    ids = {
      current: b.workflows[0]!.id,
      other: b.seedWorkflow('Two agents').workflow.id,
    };
    if (none) b.projects[0]!.workflowId = null;
    return <Picker projectId={seeded.projectId} onError={onError} />;
  });
  await expect.element(picker()).toBeVisible();
  return {...mounted, ...seeded, ...ids, onError};
}

const picker = () => page.getByRole('combobox', {name: 'Workflow'});
const pick = async (name: string) => {
  await picker().click();
  await page.getByRole('option', {name}).click();
};

describe('WorkflowPicker', () => {
  it('shows the workflow the project uses, and offers every saved one', async () => {
    await mountPicker();

    await expect.element(picker()).toHaveTextContent('Default');
    await picker().click();

    await expect.element(page.getByRole('option').first()).toBeVisible();
    expect(
      page
        .getByRole('option')
        .elements()
        .map(o => o.textContent),
    ).toEqual(['Default', 'Two agents']);
  });

  it('asks to pick one while the project has none', async () => {
    await mountPicker({none: true});

    await expect.element(picker()).toHaveTextContent('Pick a workflow');
  });

  it('puts the project on the one picked', async () => {
    const {backend, projectId, other, onError} = await mountPicker();

    await pick('Two agents');

    await expect
      .poll(() => callsTo(backend, 'tasks.board.useWorkflow'))
      .toEqual([{projectId, workflowId: other}]);
    await expect.element(picker()).toHaveTextContent('Two agents');
    expect(backend.projects[0]!.workflowId).toBe(other);
    expect(onError.mock.calls).toEqual([[null]]);
  });

  it('shows the one picked while it switches, and the one before again if it is refused', async () => {
    const {backend} = await mountPicker();
    let refuse = () => {};
    backend.api.tasks.board.useWorkflow = () =>
      new Promise((_, reject) => {
        refuse = () => reject(new Error('Not now.'));
      });

    await pick('Two agents');

    await expect.element(picker()).toHaveTextContent('Two agents');
    refuse();
    await expect.element(picker()).toHaveTextContent('Default');
  });

  it('says why it couldn’t switch while agents work', async () => {
    const {backend, taskId, current, onError} = await mountPicker();
    backend.startItem(taskId, 1);

    await pick('Two agents');

    await expect
      .poll(() => onError.mock.calls)
      .toEqual([
        [null],
        [
          "The project can't change its workflow while agents work on TUK-1. Stop them first.",
        ],
      ]);
    await expect.element(picker()).toHaveTextContent('Default');
    expect(backend.projects[0]!.workflowId).toBe(current);
  });
});
