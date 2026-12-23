import {render} from 'vitest-browser-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {rgb} from '../../test-utils';
import {ConfirmDialog} from './ConfirmDialog';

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

  it('says what goes, then, fainter and 16 under it, what stays, and a last faint line', async () => {
    await render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Remove LinkHQ?"
        cancelLabel="Keep it"
        confirmLabel="Remove project"
        onConfirm={() => {}}
        keeps="The repo stays as it is."
        note={<span>Its 2 working agents are stopped first.</span>}
      >
        tukod forgets LinkHQ.
      </ConfirmDialog>,
    );

    const goes = page.getByText('tukod forgets LinkHQ.').element();
    const stays = page.getByText('The repo stays as it is.').element();
    const note = page
      .getByText('Its 2 working agents are stopped first.')
      .element();
    expect(getComputedStyle(goes).color).toBe('rgb(138, 139, 145)');
    expect(getComputedStyle(stays).color).toBe('rgb(90, 91, 97)');
    expect(getComputedStyle(note).color).toBe('rgb(90, 91, 97)');
    expect(
      stays.getBoundingClientRect().top - goes.getBoundingClientRect().bottom,
    ).toBe(16);
    await expect
      .element(page.getByRole('alertdialog', {name: 'Remove LinkHQ?'}))
      .toHaveAccessibleDescription(
        /^tukod forgets LinkHQ\.\s*The repo stays as it is\.\s*Its 2 working agents are stopped first\.$/,
      );
  });

  it('says what would be lost between them, plain, with an orange triangle', async () => {
    await render(
      <ConfirmDialog
        open
        onOpenChange={() => {}}
        title="Delete TUK-12?"
        warning="2 files aren’t committed. They’d be lost."
        keeps="Its branch stays."
        cancelLabel="Keep it"
        confirmLabel="Delete task"
        onConfirm={() => {}}
      >
        Its folder goes.
      </ConfirmDialog>,
    );

    const lost = page
      .getByText('2 files aren’t committed. They’d be lost.')
      .element();
    expect(getComputedStyle(lost).color).toBe('rgb(198, 199, 204)');
    const mark = lost.parentElement!.querySelector('svg')!;
    expect(getComputedStyle(mark).color).toBe(rgb('#e5734f'));
    // No box round it, as an agent's own warning has none.
    expect(getComputedStyle(lost.parentElement!).borderTopWidth).toBe('0px');
    await expect
      .element(page.getByRole('alertdialog', {name: 'Delete TUK-12?'}))
      .toHaveAccessibleDescription(
        /^Its folder goes\.\s*2 files aren’t committed\. They’d be lost\.\s*Its branch stays\.$/,
      );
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
