import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {ArrowRightLeft, CircleX, Pencil, Square, Trash2} from 'lucide-react';
import {useState} from 'react';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {
  ContextMenu,
  type MenuAction,
  MenuEntry,
  MenuLine,
  MenuMore,
  MenuRow,
  MenuSection,
  MoreMenu,
} from './ActionMenu';

// The design's values (design/tukod.figcraft, Components — Task actions).
const RED = '#e5534b';
const MUTED = '#8a8b91';
const FG = '#e6e6e8';
const FG_SOFT = '#c6c7cc';
const EDGE = '#1e1f23';
const RAISED = '#0d0d0f';
const HOVER = 'rgba(255, 255, 255, 0.06)';

function actions() {
  const edit = vi.fn<() => void>();
  const cancel = vi.fn<() => void>();
  const remove = vi.fn<() => void>();
  const list: MenuAction[] = [
    {label: 'Edit task', icon: Pencil, onSelect: edit},
    {label: 'Cancel task…', icon: CircleX, onSelect: cancel},
    {label: 'Remove task…', icon: Trash2, danger: true, onSelect: remove},
  ];
  return {list, cancel, remove};
}

const more = () => page.getByRole('button', {name: "TUK-12's actions"});
const box = (element: Element) => element.getBoundingClientRect();

describe('MoreMenu', () => {
  it('is a … button, 28 square, named for what its actions are for', async () => {
    await render(<MoreMenu label="TUK-12's actions" actions={[]} />);

    await expect.element(more()).toBeVisible();
    expect(box(more().element()).width).toBe(28);
    expect(box(more().element()).height).toBe(28);
    expect(styleOf(more().element()).color).toBe(rgb(MUTED));
  });

  it('is 22 square with a 14 …, small, as on a dropdown’s row', async () => {
    await render(<MoreMenu label="TUK-12's actions" actions={[]} small />);

    expect(box(more().element()).width).toBe(22);
    expect(box(more().element()).height).toBe(22);
    expect(more().element().querySelector('svg')?.getAttribute('width')).toBe(
      '14',
    );
  });

  it('fills while hovered, and brightens its … too while its menu is open', async () => {
    const {list} = actions();
    await render(<MoreMenu label="TUK-12's actions" actions={list} />);

    await more().hover();
    await expect
      .poll(() => styleOf(more().element()).backgroundColor)
      .toBe(HOVER);
    expect(styleOf(more().element()).color).toBe(rgb(MUTED));
    await more().click();

    await expect.element(page.getByRole('menu')).toBeVisible();
    await userEvent.unhover(more());
    await expect.poll(() => styleOf(more().element()).color).toBe(rgb(FG));
    expect(styleOf(more().element()).backgroundColor).toBe(HOVER);
  });

  it('lists its actions, and runs the one chosen', async () => {
    const {list, cancel, remove} = actions();
    await render(<MoreMenu label="TUK-12's actions" actions={list} />);

    await more().click();
    const items = page.getByRole('menuitem');
    await expect
      .poll(() => items.elements().map(i => i.textContent))
      .toEqual(['Edit task', 'Cancel task…', 'Remove task…']);
    await page.getByRole('menuitem', {name: 'Cancel task…'}).click();

    expect(cancel).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  });

  it('opens 208 wide, 4 under its button, their right edges in line, on raised with an edge and no shadow', async () => {
    const {list} = actions();
    await render(
      <div style={{paddingLeft: 200}}>
        <MoreMenu label="TUK-12's actions" actions={list} />
      </div>,
    );

    await more().click();
    const menu = page.getByRole('menu');
    await expect.element(menu).toBeVisible();
    // Once it has scaled out to its size.
    await expect.poll(() => box(menu.element()).width).toBe(208);
    expect(box(menu.element()).right).toBe(box(more().element()).right);
    expect(box(menu.element()).top - box(more().element()).bottom).toBe(4);
    const look = styleOf(menu.element());
    expect(look.backgroundColor).toBe(rgb(RAISED));
    expect(look.borderTopColor).toBe(rgb(EDGE));
    expect(look.borderTopWidth).toBe('1px');
    expect(look.paddingTop).toBe('4px');
    expect(look.boxShadow).toBe('none');
  });

  it('shows each action 28 high, its mark muted before its label', async () => {
    const {list} = actions();
    await render(<MoreMenu label="TUK-12's actions" actions={list} />);

    await more().click();

    const edit = page.getByRole('menuitem', {name: 'Edit task'});
    await expect.element(edit).toBeVisible();
    await expect.poll(() => box(edit.element()).height).toBe(28);
    expect(styleOf(edit.element()).paddingLeft).toBe('10px');
    expect(styleOf(edit.element()).color).toBe(rgb(FG_SOFT));
    const mark = edit.element().querySelector('svg')!;
    expect(mark.getAttribute('width')).toBe('14');
    expect(styleOf(mark).color).toBe(rgb(MUTED));
  });

  it('shows in red, under a line, an action that loses something', async () => {
    const {list} = actions();
    await render(<MoreMenu label="TUK-12's actions" actions={list} />);

    await more().click();

    const remove = page.getByRole('menuitem', {name: 'Remove task…'});
    await expect.element(remove).toBeVisible();
    expect(styleOf(remove.element()).color).toBe(rgb(RED));
    expect(styleOf(remove.element().querySelector('svg')!).color).toBe(
      rgb(RED),
    );
    const cancel = page.getByRole('menuitem', {name: 'Cancel task…'});
    expect(styleOf(cancel.element()).color).toBe(rgb(FG_SOFT));
    const line = page.getByRole('separator').element();
    await expect.poll(() => box(line).height).toBe(1);
    expect(box(line).top - box(cancel.element()).bottom).toBe(4);
    expect(box(remove.element()).top - box(line).bottom).toBe(4);
  });
});

describe('ContextMenu', () => {
  it('opens its actions where it is right-clicked, and runs the one chosen', async () => {
    const {list, remove} = actions();
    await render(
      <ContextMenu actions={list}>
        <span>TUK-12 Sign in with Google</span>
      </ContextMenu>,
    );

    await page.getByText('TUK-12 Sign in with Google').click({button: 'right'});
    await page.getByRole('menuitem', {name: 'Remove task…'}).click();

    expect(remove).toHaveBeenCalledOnce();
  });

  it('opens beside the element it is given, not at the pointer, open while it shows', async () => {
    const {list} = actions();
    function Beside() {
      const [anchor, setAnchor] = useState<HTMLElement | null>(null);
      return (
        <div className="mt-40 ml-40 flex">
          <span ref={setAnchor} className="w-100">
            Anchor
          </span>
          <ContextMenu
            actions={list}
            anchor={anchor}
            side="right"
            align="start"
            sideOffset={4}
            className="ml-100"
          >
            <span>TUK-12</span>
          </ContextMenu>
        </div>
      );
    }
    await render(<Beside />);
    const held = page.getByText('TUK-12').element().parentElement!;

    await page.getByText('TUK-12').click({button: 'right'});
    const menu = page.getByRole('menu');
    await expect.element(menu).toBeVisible();
    await expect.poll(() => box(menu.element()).width).toBe(208);

    const anchor = box(page.getByText('Anchor').element());
    expect(box(menu.element()).left).toBe(anchor.right + 4);
    expect(box(menu.element()).top).toBe(anchor.top);
    expect(held.hasAttribute('data-open')).toBe(true);
  });

  it('opens from the keyboard, with Shift+F10 on what it holds', async () => {
    const {list} = actions();
    await render(
      <ContextMenu actions={list}>
        <button type="button">TUK-12</button>
      </ContextMenu>,
    );

    await page.getByRole('button', {name: 'TUK-12'}).click();
    await userEvent.keyboard('{Shift>}{F10}{/Shift}');

    await expect
      .element(page.getByRole('menuitem', {name: 'Cancel task…'}))
      .toBeVisible();
  });
});

describe('ContextMenu with its rows drawn by hand', () => {
  async function openMenu() {
    const picked = vi.fn<(what: string) => void>();
    const {list} = actions();
    await render(
      <ContextMenu
        menu={
          <>
            <MenuSection title="Agents">
              <MenuRow
                icon={<i data-logo />}
                status="running · 2:14"
                tone="working"
                end={Square}
                does="Stop Build"
                onSelect={() => picked('Build')}
              >
                Build
              </MenuRow>
              <MenuRow icon={<i />} status="stopped · finished at 14:04">
                Reviewer
              </MenuRow>
            </MenuSection>
            <MenuLine />
            <MenuSection title="Ticket">
              <MenuMore icon={ArrowRightLeft} label="Move to">
                <MenuRow icon={<i />} onSelect={() => picked('Review')}>
                  Review
                </MenuRow>
              </MenuMore>
              <MenuEntry action={list[0]!} />
            </MenuSection>
          </>
        }
      >
        <span>TUK-12</span>
      </ContextMenu>,
    );
    await page.getByText('TUK-12').click({button: 'right'});
    await expect.element(page.getByRole('menu')).toBeVisible();
    return picked;
  }
  const row = (name: string) => page.getByRole('menuitem', {name});

  it('titles its sections, and puts how a row is and what it does at its right', async () => {
    const picked = await openMenu();
    const build = row('Build running · 2:14');

    // As wide as its longest row needs, once it has scaled in.
    const width = () => box(page.getByRole('menu').element()).width;
    await expect.poll(width).toBeGreaterThan(232);
    expect(width()).toBeLessThanOrEqual(320);
    const long = page.getByText('stopped · finished at 14:04').element();
    expect(long.scrollWidth).toBe(long.clientWidth);
    await expect
      .element(page.getByRole('group', {name: 'Agents'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('group', {name: 'Ticket'}))
      .toBeVisible();
    expect(build.element().getAttribute('title')).toBe('Stop Build');
    const mark = build.element().querySelector('svg')!;
    const status = page.getByText('running · 2:14').element();
    expect(box(mark).left).toBeGreaterThan(box(status).right);
    // The whole row does it.
    await build.click({position: {x: 60, y: 14}});

    expect(picked.mock.calls).toEqual([['Build']]);
  });

  it('only says how a row is when there is nothing it can do', async () => {
    const picked = await openMenu();
    const reviewer = row('Reviewer stopped · finished at 14:04');

    await expect.element(reviewer).toHaveAttribute('aria-disabled', 'true');
    expect(styleOf(reviewer.element()).opacity).toBe('1');
    expect(reviewer.element().querySelector('svg')).toBeNull();
    await reviewer.click({force: true});

    expect(picked).not.toHaveBeenCalled();
    await expect.element(page.getByRole('menu')).toBeVisible();
  });

  it('opens a row’s own rows beside it, by keys too', async () => {
    const picked = await openMenu();

    await row('Move to').hover();
    await expect.element(row('Review')).toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect.element(row('Review')).not.toBeInTheDocument();
    await userEvent.keyboard('{ArrowRight}');
    await expect.element(row('Review')).toBeVisible();
    await userEvent.keyboard('{Enter}');

    expect(picked.mock.calls).toEqual([['Review']]);
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
  });
});
