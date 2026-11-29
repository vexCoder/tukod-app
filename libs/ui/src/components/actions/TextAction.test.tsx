import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {TextAction} from './TextAction';

const ACCENT = '#6b76db';
const FAINT = '#5a5b61';
const MUTED = '#8a8b91';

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

  it('is faint, its mark before, when it adds or leads onward', async () => {
    await render(
      <div>
        <TextAction kind="add">Add goal</TextAction>
        <TextAction kind="link">Edit workflows</TextAction>
      </div>,
    );

    for (const name of ['Add goal', 'Edit workflows']) {
      const action = page.getByRole('button', {name}).element();
      expect(styleOf(action).color).toBe(rgb(FAINT));
      expect(action.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    }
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
