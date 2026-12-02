import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../../test-utils';
import {NoteEditor, SavedNote} from './DiffNote';

const ACCENT = '#e6e6e8';
const EDGE = '#1e1f23';

const box = () => page.getByRole('textbox', {name: 'Review note'});

describe('NoteEditor', () => {
  it('writes in a box edged in the accent, saying it is a draft', async () => {
    await render(<NoteEditor onSave={() => {}} onCancel={() => {}} />);

    await expect.element(box()).toHaveFocus();
    const edge = box().element().parentElement!;
    expect(sameColor(styleOf(edge).borderColor, ACCENT)).toBe(true);
    await expect
      .element(page.getByText('A draft until you send your notes'))
      .toBeVisible();
  });

  it('starts from a saved note’s text, and saves what is written, trimmed', async () => {
    const onSave = vi.fn<(text: string) => void>();
    await render(
      <NoteEditor initial="Keep it." onSave={onSave} onCancel={() => {}} />,
    );

    await expect.element(box()).toHaveValue('Keep it.');
    await userEvent.type(box(), ' Or not.  ');
    await page.getByRole('button', {name: 'Save note'}).click();

    expect(onSave).toHaveBeenCalledExactlyOnceWith('Keep it. Or not.');
  });

  it('saves nothing blank', async () => {
    const onSave = vi.fn<(text: string) => void>();
    await render(<NoteEditor onSave={onSave} onCancel={() => {}} />);

    await userEvent.type(box(), '   ');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');

    await expect
      .element(page.getByRole('button', {name: 'Save note'}))
      .toBeDisabled();
    expect(onSave).not.toHaveBeenCalled();
  });

  it('saves with Ctrl+Enter, keeps Enter for a new line, and cancels with Esc or Cancel', async () => {
    const onSave = vi.fn<(text: string) => void>();
    const onCancel = vi.fn<() => void>();
    await render(<NoteEditor onSave={onSave} onCancel={onCancel} />);

    await userEvent.type(box(), 'One{Enter}two');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(onSave).toHaveBeenCalledExactlyOnceWith('One\ntwo');

    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe('SavedNote', () => {
  it('says who wrote it and that it is a draft, then what, with Edit and Delete', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <SavedNote
        text={'Take it from the config.\nNot from here.'}
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    const note = page.getByRole('article', {name: 'Review note'});
    await expect
      .element(note)
      .toHaveTextContent(
        'Youreview note · draftEditDeleteTake it from the config. Not from here.',
      );
    expect(sameColor(styleOf(note.element()).borderColor, EDGE)).toBe(true);
    await note.getByRole('button', {name: 'Edit'}).click();
    await note.getByRole('button', {name: 'Delete'}).click();
    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('can only be read without them, and says where it was once its line is gone', async () => {
    await render(
      <SavedNote
        text="Still needed?"
        where="line 120, no longer in the diff"
      />,
    );

    await expect
      .element(page.getByRole('article', {name: 'Review note'}))
      .toHaveTextContent(
        'Youreview note · draft· line 120, no longer in the diffStill needed?',
      );
    expect(page.getByRole('button').elements()).toEqual([]);
  });
});
