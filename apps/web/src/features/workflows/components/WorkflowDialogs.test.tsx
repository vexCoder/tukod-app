import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {NameDialog, RemoveWorkflowDialog} from './WorkflowDialogs';

const dialog = (name: string) => page.getByRole('dialog', {name});
const nameField = () => page.getByRole('textbox', {name: 'Name'});

describe('NameDialog', () => {
  it('asks for a name, empty by default, with its own title and button', async () => {
    await render(
      <NameDialog
        title="New workflow"
        confirmLabel="Add workflow"
        onSave={async () => {}}
        onClose={() => {}}
      />,
    );

    await expect.element(dialog('New workflow')).toBeVisible();
    await expect.element(nameField()).toHaveValue('');
    await expect.element(nameField()).toHaveFocus();
    await expect
      .element(nameField())
      .toHaveAttribute('placeholder', 'Review heavy');
    await expect
      .element(page.getByRole('button', {name: 'Add workflow'}))
      .toBeVisible();
  });

  it('starts with the name it is given, and saves the one typed, then closes', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    const onClose = vi.fn<() => void>();
    await render(
      <NameDialog
        title="Rename workflow"
        confirmLabel="Rename"
        initial="Default"
        onSave={onSave}
        onClose={onClose}
      />,
    );

    await expect.element(nameField()).toHaveValue('Default');
    await nameField().fill('Review heavy');
    await page.getByRole('button', {name: 'Rename'}).click();

    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(onSave.mock.calls).toEqual([['Review heavy']]);
  });

  it('saves on Enter', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    await render(
      <NameDialog
        title="New workflow"
        confirmLabel="Add workflow"
        onSave={onSave}
        onClose={() => {}}
      />,
    );

    await nameField().fill('Review heavy');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onSave.mock.calls).toEqual([['Review heavy']]);
  });

  it('shows a refusal under the field and stays open, until a name is saved', async () => {
    const onSave = vi
      .fn<(name: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('A workflow needs a name.'))
      .mockResolvedValue(undefined);
    const onClose = vi.fn<() => void>();
    await render(
      <NameDialog
        title="New workflow"
        confirmLabel="Add workflow"
        onSave={onSave}
        onClose={onClose}
      />,
    );

    await page.getByRole('button', {name: 'Add workflow'}).click();
    await expect
      .element(dialog('New workflow').getByRole('alert'))
      .toHaveTextContent('A workflow needs a name.');
    await expect.element(nameField()).toBeInvalid();
    expect(onClose).not.toHaveBeenCalled();

    await nameField().fill('Review heavy');
    await page.getByRole('button', {name: 'Add workflow'}).click();

    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    await expect.element(nameField()).not.toBeInvalid();
    expect(onSave.mock.calls).toEqual([[''], ['Review heavy']]);
  });

  it('closes without saving on Cancel or Esc', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    const onClose = vi.fn<() => void>();
    await render(
      <NameDialog
        title="New workflow"
        confirmLabel="Add workflow"
        onSave={onSave}
        onClose={onClose}
      />,
    );

    await nameField().fill('Review heavy');
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    await page.getByRole('button', {name: 'Cancel'}).click();

    await expect.poll(() => onClose.mock.calls.length).toBe(2);
    expect(onSave).not.toHaveBeenCalled();
  });
});

describe('RemoveWorkflowDialog', () => {
  it('asks before the workflow goes, saying what goes with it', async () => {
    await render(
      <RemoveWorkflowDialog
        name="Review heavy"
        onRemove={async () => {}}
        onClose={() => {}}
      />,
    );

    const asking = page.getByRole('alertdialog', {
      name: 'Remove Review heavy?',
    });
    await expect
      .element(asking)
      .toHaveAccessibleDescription(
        'Its columns, agents and nodes go with it. Task boards made from it keep their own copies.',
      );
    await expect
      .element(asking.getByRole('button', {name: 'Remove workflow'}))
      .toHaveFocus();
  });

  it('removes it once you say so', async () => {
    const onRemove = vi.fn<() => Promise<void>>(async () => {});
    const onClose = vi.fn<() => void>();
    await render(
      <RemoveWorkflowDialog
        name="Review heavy"
        onRemove={onRemove}
        onClose={onClose}
      />,
    );

    await page.getByRole('button', {name: 'Remove workflow'}).click();

    await expect.poll(() => onRemove.mock.calls.length).toBe(1);
    expect(onClose).not.toHaveBeenCalled();
  });

  it('keeps it on Keep it, removing nothing', async () => {
    const onRemove = vi.fn<() => Promise<void>>(async () => {});
    const onClose = vi.fn<() => void>();
    await render(
      <RemoveWorkflowDialog
        name="Review heavy"
        onRemove={onRemove}
        onClose={onClose}
      />,
    );

    await page.getByRole('button', {name: 'Keep it'}).click();

    await expect.poll(() => onClose.mock.calls.length).toBe(1);
    expect(onRemove).not.toHaveBeenCalled();
  });

  it('shows a refusal in the dialog, cleared when you try again', async () => {
    let refuse = true;
    const onRemove = vi.fn<() => Promise<void>>(async () => {
      if (refuse) throw new Error('There is no workflow "workflow-9".');
    });
    await render(
      <RemoveWorkflowDialog
        name="Review heavy"
        onRemove={onRemove}
        onClose={() => {}}
      />,
    );

    await page.getByRole('button', {name: 'Remove workflow'}).click();
    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('There is no workflow "workflow-9".');
    refuse = false;
    await page.getByRole('button', {name: 'Remove workflow'}).click();

    await expect.element(page.getByRole('alert')).not.toBeInTheDocument();
    expect(onRemove).toHaveBeenCalledTimes(2);
  });
});
