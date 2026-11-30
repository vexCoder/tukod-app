import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {FolderOpen} from 'lucide-react';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {TextAction} from './TextAction';

const ACCENT = '#6b76db';
const FAINT = '#5a5b61';
const MUTED = '#8a8b91';
const FG_SOFT = '#c6c7cc';

describe('TextAction', () => {
  it('runs its action when pressed', async () => {
    const onClick = vi.fn<() => void>();
    await render(<TextAction onClick={onClick}>Save</TextAction>);

    await page.getByRole('button', {name: 'Save'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('is the accent with its arrow after when it is the main one', async () => {
    await render(<TextAction kind="go">Save</TextAction>);

    const save = page.getByRole('button', {name: 'Save'}).element();
    expect(styleOf(save).color).toBe(rgb(ACCENT));
    expect(styleOf(save).fontWeight).toBe('600');
    expect(save.lastElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('is faint, its + before, when it adds', async () => {
    await render(<TextAction kind="add">Add goal</TextAction>);

    const add = page.getByRole('button', {name: 'Add goal'}).element();
    expect(styleOf(add).color).toBe(rgb(FAINT));
    expect(add.firstElementChild?.tagName.toLowerCase()).toBe('svg');
  });

  it('is muted, its arrow after, when it leads onward', async () => {
    await render(<TextAction kind="link">All 23 facts</TextAction>);

    const link = page.getByRole('button', {name: 'All 23 facts'}).element();
    expect(styleOf(link).color).toBe(rgb(MUTED));
    expect(styleOf(link).fontWeight).toBe('400');
    expect(link.firstChild?.textContent).toBe('All 23 facts');
    const arrow = link.lastElementChild!;
    expect(arrow.tagName.toLowerCase()).toBe('svg');
    expect(arrow.getAttribute('width')).toBe('12');
  });

  it('puts another mark before its words, like a folder for Choose…', async () => {
    await render(
      <TextAction kind="link" icon={FolderOpen}>
        Choose…
      </TextAction>,
    );

    const choose = page.getByRole('button', {name: 'Choose…'}).element();
    expect(choose.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(choose.lastChild?.textContent).toBe('Choose…');
  });

  it('brightens and underlines a link onward while hovered', async () => {
    await render(<TextAction kind="link">All 23 facts</TextAction>);
    const link = page.getByRole('button', {name: 'All 23 facts'});

    await link.hover();

    await expect.poll(() => styleOf(link.element()).color).toBe(rgb(FG_SOFT));
    await expect
      .poll(() => styleOf(link.element()).borderBottomColor)
      .toBe(rgb(FG_SOFT));
  });

  it('is underlined while hovered', async () => {
    await render(<TextAction kind="add">Add goal</TextAction>);
    const add = page.getByRole('button', {name: 'Add goal'});

    await userEvent.unhover(add);
    expect(styleOf(add.element()).borderBottomColor).toBe('rgba(0, 0, 0, 0)');
    await add.hover();

    await expect
      .poll(() => styleOf(add.element()).borderBottomColor)
      .toBe(rgb(MUTED));
    expect(styleOf(add.element()).color).toBe(rgb(MUTED));
  });

  it('is small and muted over a faint line, with no mark, when it is another way out', async () => {
    await render(<TextAction kind="underline">Cancel it instead</TextAction>);

    const other = page
      .getByRole('button', {name: 'Cancel it instead'})
      .element();
    expect(styleOf(other).color).toBe(rgb(MUTED));
    expect(styleOf(other).fontSize).toBe('12px');
    expect(styleOf(other).borderBottomColor).toBe(rgb(FAINT));
    expect(other.querySelector('svg')).toBeNull();
  });

  it('can be a link, keeping where it goes', async () => {
    await render(
      <TextAction kind="link" render={<a href="#/workflows" />}>
        Edit workflows
      </TextAction>,
    );

    await expect
      .element(page.getByRole('link', {name: 'Edit workflows'}))
      .toHaveAttribute('href', '#/workflows');
  });
});
