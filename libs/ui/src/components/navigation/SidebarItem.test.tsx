import {
  MessageSquare,
  NotebookText,
  Pencil,
  SquareKanban,
  Trash2,
} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Sidebar} from '../../layout/Sidebar';
import {SidebarItem, SidebarSection, SidebarTask} from './SidebarItem';

const HOVER = '#ffffff0f';

describe('SidebarItem', () => {
  it('opens its page, named with its count, lit while it is shown', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <div>
        <SidebarItem
          icon={MessageSquare}
          label="Chats"
          count={3}
          onOpen={onOpen}
        />
        <SidebarItem icon={NotebookText} label="Overview" open />
      </div>,
    );

    await page.getByRole('button', {name: 'Chats, 3'}).click();
    expect(onOpen).toHaveBeenCalledOnce();
    const overview = page.getByRole('button', {name: 'Overview'});
    await expect.element(overview).toHaveAttribute('aria-current', 'page');
    const fill = overview.element().querySelector('[data-open-fill]');
    expect(fill && styleOf(fill).backgroundColor).toBe(rgb(HOVER));
    expect(
      page
        .getByRole('button', {name: 'Chats, 3'})
        .element()
        .querySelector('[data-open-fill]'),
    ).toBeNull();
  });

  it('shows a … in place of its count while hovered, with the same menu on a right-click', async () => {
    const rename = vi.fn<() => void>();
    const remove = vi.fn<() => void>();
    const onOpen = vi.fn<() => void>();
    await render(
      <SidebarItem
        icon={MessageSquare}
        label="Default"
        count={14}
        onOpen={onOpen}
        actions={[
          {label: 'Rename…', icon: Pencil, onSelect: rename},
          {
            label: 'Delete…',
            icon: Trash2,
            danger: true,
            disabled: true,
            onSelect: remove,
          },
        ]}
      />,
    );
    const item = page.getByRole('button', {name: 'Default, 14'});
    const more = page.getByRole('button', {name: "Default's actions"});
    const count = page.getByText('14', {exact: true});
    const shown = () => [
      styleOf(count.element()).visibility,
      styleOf(more.element()).opacity,
    ];
    await userEvent.unhover(item);
    await expect.poll(shown).toEqual(['visible', '0']);

    await item.hover();
    await expect.poll(shown).toEqual(['hidden', '1']);
    await more.click();
    await page.getByRole('menuitem', {name: 'Rename…'}).click();
    await expect.element(page.getByRole('menu')).not.toBeInTheDocument();
    await item.click({button: 'right'});
    const gone = page.getByRole('menuitem', {name: 'Delete…'});
    await expect.element(gone).toHaveAttribute('aria-disabled', 'true');
    await gone.click({force: true});

    expect(rename).toHaveBeenCalledOnce();
    expect(remove).not.toHaveBeenCalled();
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('runs edge to edge, its icon and count 20 in, a task’s page 40 in', async () => {
    await render(
      <div style={{display: 'flex', height: 600}}>
        <Sidebar title="tukod">
          <SidebarItem icon={MessageSquare} label="Chats" count={3} open />
          <SidebarSection title="Project">
            <SidebarItem icon={NotebookText} label="Overview" />
          </SidebarSection>
          <SidebarTask taskKey="TUK-1" title="Sign out" defaultOpen>
            <SidebarItem nested icon={SquareKanban} label="Board" />
          </SidebarTask>
        </Sidebar>
      </div>,
    );

    const edge = page
      .getByRole('navigation', {name: 'tukod pages'})
      .element()
      .getBoundingClientRect();
    const chats = page.getByRole('button', {name: 'Chats, 3'}).element();
    const row = chats.getBoundingClientRect();
    // From the sidebar's left edge to its 1px divider.
    expect([row.left, row.right]).toEqual([edge.left, edge.right - 1]);
    expect(row.height).toBe(28);
    const icon = chats.querySelector('svg')!.getBoundingClientRect();
    expect(icon.left - edge.left).toBe(20);
    const count = page.getByText('3', {exact: true}).element();
    expect(edge.right - 1 - count.getBoundingClientRect().right).toBe(20);
    const project = page.getByRole('button', {name: 'Project'}).element();
    expect(project.getBoundingClientRect().left).toBe(edge.left);
    expect(styleOf(project).paddingLeft).toBe('20px');
    const board = page
      .getByRole('button', {name: 'Board'})
      .element()
      .querySelector('svg')!
      .getBoundingClientRect();
    expect(board.left - edge.left).toBe(40);
  });

  it('slides its open fill to the item opened next', async () => {
    function Pages() {
      const [open, setOpen] = useState('overview');
      return (
        <div className="flex w-207 flex-col">
          <SidebarItem
            icon={NotebookText}
            label="Overview"
            open={open === 'overview'}
            onOpen={() => setOpen('overview')}
          />
          <SidebarItem
            icon={MessageSquare}
            label="Chats"
            open={open === 'chats'}
            onOpen={() => setOpen('chats')}
          />
        </div>
      );
    }
    await render(<Pages />);
    const chats = page.getByRole('button', {name: 'Chats'});

    await chats.click();
    const fill = chats.element().querySelector('[data-open-fill]') as Element;
    // Just after the move it is still on its way, part over the item before.
    const top = (el: Element) => el.getBoundingClientRect().top;
    expect(top(fill)).toBeLessThan(top(chats.element()));
    await expect.poll(() => top(fill)).toBe(top(chats.element()));
  });
});

describe('SidebarSection and SidebarTask', () => {
  it('open and close the pages under them', async () => {
    await render(
      <SidebarSection title="Tasks">
        <SidebarTask taskKey="TUK-12" title="Google auth" defaultOpen>
          <SidebarItem icon={SquareKanban} label="Board" nested />
        </SidebarTask>
      </SidebarSection>,
    );
    const task = page.getByRole('button', {name: 'TUK-12 Google auth'});

    await expect
      .element(page.getByRole('button', {name: 'Board'}))
      .toBeVisible();
    await task.click();
    await expect
      .element(page.getByRole('button', {name: 'Board'}))
      .not.toBeInTheDocument();
    await task.click();
    await page.getByRole('button', {name: 'Tasks'}).click();

    await expect
      .element(page.getByRole('button', {name: 'TUK-12 Google auth'}))
      .not.toBeInTheDocument();
  });
});
