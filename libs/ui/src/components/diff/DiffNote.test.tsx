import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {sameColor, styleOf} from '../../test-utils';
import {NoteEditor, SavedNote} from './DiffNote';

const EDGE = '#1e1f23';

const box = () => page.getByRole('textbox', {name: 'Review note'});

describe('NoteEditor', () => {
  it('writes in a box with a faint line over and under it, saying the lines it is about and that it is a draft', async () => {
    await render(
      <NoteEditor about="Line 86" onSave={() => {}} onCancel={() => {}} />,
    );

    await expect.element(box()).toHaveFocus();
    const edge = styleOf(box().element().parentElement!);
    expect(sameColor(edge.borderTopColor, EDGE)).toBe(true);
    expect([
      edge.borderTopWidth,
      edge.borderRightWidth,
      edge.borderBottomWidth,
      edge.borderLeftWidth,
    ]).toEqual(['1px', '0px', '1px', '0px']);
    await expect.element(page.getByText('Line 86')).toBeVisible();
    await expect
      .element(page.getByText('A draft until you send your notes'))
      .toBeVisible();
  });

  it('starts from a saved note’s text, and saves what is written, trimmed', async () => {
    const onSave = vi.fn<(text: string) => void>();
    await render(
      <NoteEditor
        about="Line 86"
        initial="Keep it."
        onSave={onSave}
        onCancel={() => {}}
      />,
    );

    await expect.element(box()).toHaveValue('Keep it.');
    await userEvent.type(box(), ' Or not.  ');
    await page.getByRole('button', {name: 'Save note'}).click();

    expect(onSave).toHaveBeenCalledExactlyOnceWith('Keep it. Or not.');
  });

  it('saves nothing blank', async () => {
    const onSave = vi.fn<(text: string) => void>();
    await render(
      <NoteEditor about="Line 86" onSave={onSave} onCancel={() => {}} />,
    );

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
    await render(
      <NoteEditor about="Line 86" onSave={onSave} onCancel={onCancel} />,
    );

    await userEvent.type(box(), 'One{Enter}two');
    await userEvent.keyboard('{Control>}{Enter}{/Control}');
    expect(onSave).toHaveBeenCalledExactlyOnceWith('One\ntwo');

    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();
    expect(onCancel).toHaveBeenCalledTimes(2);
  });
});

describe('SavedNote', () => {
  it('says the lines it is about and that it is a draft, then what, with Edit and Delete', async () => {
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <SavedNote
        about="Lines 86 to 88"
        text={'Take it from the config.\nNot from here.'}
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );

    const note = page.getByRole('article', {name: 'Review note'});
    await expect
      .element(note)
      .toHaveTextContent(
        'Lines 86 to 88 · draftEditDeleteTake it from the config. Not from here.',
      );
    expect(sameColor(styleOf(note.element()).borderTopColor, EDGE)).toBe(true);
    await note.getByRole('button', {name: 'Edit'}).click();
    await note.getByRole('button', {name: 'Delete'}).click();
    expect(onEdit).toHaveBeenCalledOnce();
    expect(onRemove).toHaveBeenCalledOnce();
  });

  it('can only be read without them', async () => {
    await render(
      <SavedNote
        about="Line 120, no longer in the diff"
        text="Still needed?"
      />,
    );

    await expect
      .element(page.getByRole('article', {name: 'Review note'}))
      .toHaveTextContent(
        'Line 120, no longer in the diff · draftStill needed?',
      );
    expect(page.getByRole('button').elements()).toEqual([]);
  });

  it('says when it is pointed at, by the mouse or the keyboard', async () => {
    const onPoint = vi.fn<(pointed: boolean) => void>();
    await render(
      <SavedNote
        about="Line 86"
        text="Hm."
        onPoint={onPoint}
        onEdit={() => {}}
      />,
    );

    await userEvent.hover(page.getByText('Hm.'));
    await userEvent.unhover(page.getByText('Hm.'));
    expect(onPoint.mock.calls).toEqual([[true], [false]]);
    page.getByRole('button', {name: 'Edit'}).element().focus();
    expect(onPoint).toHaveBeenLastCalledWith(true);
  });
});
