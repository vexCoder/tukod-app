import {ListChecks} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ConfirmDialog} from './ConfirmDialog';
import {Dialog, type DialogProps} from './Dialog';
import {EmptyState} from './EmptyState';

/** A dialog that opens from a button, with a field, closing as it says. */
function Opened(
  props: Partial<DialogProps> & {onOpen?: (open: boolean) => void},
) {
  const {onOpen, onConfirm = () => {}, ...rest} = props;
  const [open, setOpen] = useState(true);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        New task
      </button>
      <Dialog
        title="New task"
        confirmLabel="Add task"
        note="It becomes TUK-13, in its own worktree."
        {...rest}
        open={open}
        onOpenChange={next => {
          setOpen(next);
          onOpen?.(next);
        }}
        onConfirm={onConfirm}
      >
        <label>
          Title
          <input />
        </label>
      </Dialog>
    </>
  );
}

describe('Dialog', () => {
  it('is named by its title, with its fields and its note', async () => {
    await render(<Opened />);

    const dialog = page.getByRole('dialog', {name: 'New task'});
    await expect.element(dialog).toBeVisible();
    await expect
      .element(dialog.getByRole('textbox', {name: 'Title'}))
      .toBeInTheDocument();
    await expect
      .element(dialog.getByText('It becomes TUK-13, in its own worktree.'))
      .toBeVisible();
  });

  it('runs its main action on Enter in a field, once while it runs', async () => {
    let finish = () => {};
    const onConfirm = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );
    await render(<Opened onConfirm={onConfirm} />);

    await page.getByRole('textbox', {name: 'Title'}).click();
    await userEvent.keyboard('{Enter}');
    const add = page.getByRole('button', {name: 'Add task'});
    await expect.element(add).toBeDisabled();
    await userEvent.keyboard('{Enter}');
    expect(onConfirm).toHaveBeenCalledOnce();

    finish();
    await expect.element(add).toBeEnabled();
  });

  it("won't run its main action while it is stopped", async () => {
    const onConfirm = vi.fn<() => void>();
    await render(<Opened onConfirm={onConfirm} confirmDisabled />);

    await page.getByRole('textbox', {name: 'Title'}).click();
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('button', {name: 'Add task'}))
      .toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes with Cancel or Esc, without its main action', async () => {
    const onOpen = vi.fn<(open: boolean) => void>();
    const onConfirm = vi.fn<() => void>();
    await render(<Opened onOpen={onOpen} onConfirm={onConfirm} />);

    await page.getByRole('button', {name: 'Cancel'}).click();
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();
    await page.getByRole('button', {name: 'New task'}).click();
    await expect.element(page.getByRole('dialog')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(page.getByRole('dialog')).not.toBeInTheDocument();

    expect(onOpen.mock.calls).toEqual([[false], [false]]);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('ConfirmDialog', () => {
  function Asked({
    onConfirm,
    onOpen,
  }: {
    onConfirm: () => void;
    onOpen: (open: boolean) => void;
  }) {
    const [open, setOpen] = useState(true);
    return (
      <ConfirmDialog
        open={open}
        onOpenChange={next => {
          setOpen(next);
          onOpen(next);
        }}
        title="Remove TUK-9?"
        cancelLabel="Keep it"
        confirmLabel="Remove task"
        onConfirm={onConfirm}
      >
        Its worktree goes, with every change in it.
      </ConfirmDialog>
    );
  }

  it('asks its question, saying what happens, ready to agree on Enter', async () => {
    const onConfirm = vi.fn<() => void>();
    await render(<Asked onConfirm={onConfirm} onOpen={() => {}} />);

    const dialog = page.getByRole('alertdialog', {name: 'Remove TUK-9?'});
    await expect
      .element(dialog)
      .toHaveAccessibleDescription(
        'Its worktree goes, with every change in it.',
      );
    await expect
      .element(page.getByRole('button', {name: 'Remove task'}))
      .toHaveFocus();
    await userEvent.keyboard('{Enter}');

    expect(onConfirm).toHaveBeenCalledOnce();
  });

  it('keeps things as they are with its other answer', async () => {
    const onConfirm = vi.fn<() => void>();
    const onOpen = vi.fn<(open: boolean) => void>();
    await render(<Asked onConfirm={onConfirm} onOpen={onOpen} />);

    await page.getByRole('button', {name: 'Keep it'}).click();

    await expect.element(page.getByRole('alertdialog')).not.toBeInTheDocument();
    expect(onOpen).toHaveBeenCalledWith(false);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});

describe('EmptyState', () => {
  it('says what is missing, the one way to start, and what to ask instead', async () => {
    await render(
      <EmptyState
        icon={ListChecks}
        title="No tasks yet"
        action={<button type="button">New task</button>}
        ask="Plan a task for signing in with Google."
      >
        A task is planned with Claude Code, then worked across its own board.
      </EmptyState>,
    );

    await expect
      .element(page.getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'A task is planned with Claude Code, then worked across its own board.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'New task'}))
      .toBeVisible();
    await expect
      .element(page.getByText('“Plan a task for signing in with Google.”'))
      .toBeVisible();
  });
});
