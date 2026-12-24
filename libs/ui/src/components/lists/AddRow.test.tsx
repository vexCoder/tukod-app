import {Tag} from 'lucide-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box, byText} from '../../test-layout';
import {rgb, styleOf} from '../../test-utils';
import {Icon} from '../base/Icon';
import {AddRow} from './AddRow';
import {ListGroup} from './ListGroup';
import {ListRow} from './ListRow';

const FAINT = '#5a5b61';
const SECONDARY = '#c6c7cc';
const HOVER = '#ffffff0f';

/** A list of one label, ending in its add row. */
function Labels() {
  return (
    <div className="w-600">
      <ListRow
        icon={<Icon icon={Tag} label="label" />}
        title="billing"
        onOpen={() => {}}
      />
      <AddRow label="Add label" onAdd={() => {}} />
    </div>
  );
}

describe('AddRow', () => {
  it('is an item like the rows: 38 high, its + where their icons are and its words where their titles start', async () => {
    await render(<Labels />);

    const add = page.getByRole('button', {name: 'Add label'}).element();
    const plus = add.querySelector('svg')!;
    const icon = page.getByRole('img', {name: 'label'}).element();
    const row = icon.parentElement!;
    expect(box(add).height).toBe(38);
    expect(box(add).width).toBe(600);
    expect(plus.getAttribute('width')).toBe('12');
    // The 12 plus sits centred where the rows' 14 icons do.
    expect(box(plus).left - box(icon).left).toBe(1);
    expect(box(plus).top - box(add).top).toBe(box(icon).top - box(row).top + 1);
    expect(box(byText('Add label')).left).toBe(box(byText('billing')).left);
  });

  it('lines up with the rows under a group’s band, 40 in', async () => {
    await render(
      <ListGroup title="Rules" count={1}>
        <ListRow icon={<Icon icon={Tag} label="rule" />} title="No Xero" />
        <AddRow label="Add rule" onAdd={() => {}} />
      </ListGroup>,
    );

    const add = page.getByRole('button', {name: 'Add rule'}).element();
    expect(box(add.querySelector('svg')!).left - box(add).left).toBe(41);
    expect(box(byText('Add rule')).left).toBe(box(byText('No Xero')).left);
  });

  it('is faint, and lights up like a row while hovered', async () => {
    await render(<Labels />);
    const add = page.getByRole('button', {name: 'Add label'});
    const words = byText('Add label');

    await userEvent.unhover(add);
    expect(styleOf(words).color).toBe(rgb(FAINT));
    expect(styleOf(words).fontSize).toBe('13px');
    await add.hover();

    await expect.poll(() => styleOf(words).color).toBe(rgb(SECONDARY));
    await expect
      .poll(() => styleOf(add.element()).backgroundColor)
      .toBe(rgb(HOVER));
  });

  it('opens what it adds', async () => {
    const onAdd = vi.fn<() => void>();
    await render(<AddRow label="Add folder" onAdd={onAdd} />);

    await page.getByRole('button', {name: 'Add folder'}).click();

    expect(onAdd).toHaveBeenCalledOnce();
  });
});
