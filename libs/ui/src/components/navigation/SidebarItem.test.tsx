import {MessageSquare, NotebookText, SquareKanban} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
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
