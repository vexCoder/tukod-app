import {
  MessageSquare,
  NotebookText,
  Settings,
  SquareKanban,
} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {AppShell} from '../../layout/AppShell';
import {Rail} from '../../layout/Rail';
import {Sidebar} from '../../layout/Sidebar';
import {ChatHeader, type ChatChoice} from './ChatHeader';
import {RailButton, RailProject} from './RailSlot';
import {SidebarItem, SidebarSection, SidebarTask} from './SidebarItem';
import {BackButton, PageTitle, WindowBar} from './WindowBar';

const ACCENT = '#6b76db';
const RAISED = '#0d0d0f';
const WORKING = '#e4b64b';
const NEEDS_YOU = '#e5734f';
const HOVER = '#ffffff0f';

describe('RailProject', () => {
  it('is its project’s key on a round badge, named by the project', async () => {
    const onOpen = vi.fn<() => void>();
    await render(
      <RailProject projectKey="LHQ" name="linkhq" onOpen={onOpen} />,
    );
    const slot = page.getByRole('button', {name: 'linkhq'});

    await slot.click();

    expect(onOpen).toHaveBeenCalledOnce();
    await expect.element(slot).toHaveTextContent('LHQ');
    const badge = page.getByText('LHQ').element();
    expect(styleOf(badge).backgroundColor).toBe(rgb(RAISED));
    expect(styleOf(badge).borderRadius).toBe('9999px');
  });

  it('is lit and marked current while open', async () => {
    await render(<RailProject projectKey="TUK" name="tukod" open />);

    const slot = page.getByRole('button', {name: 'tukod'});
    await expect.element(slot).toHaveAttribute('aria-current', 'page');
    expect(styleOf(page.getByText('TUK').element()).backgroundColor).toBe(
      rgb(ACCENT),
    );
  });

  it('says, with a dot, whether its agents are working or need you', async () => {
    await render(
      <Rail>
        <RailProject projectKey="TUK" name="tukod" activity="working" />
        <RailProject projectKey="PIX" name="pixel" activity="needs-you" />
      </Rail>,
    );

    const dotOf = (name: string) =>
      page
        .getByRole('button', {name})
        .element()
        .querySelector('[data-activity]') as Element;
    expect(styleOf(dotOf('tukod, working')).backgroundColor).toBe(rgb(WORKING));
    expect(styleOf(dotOf('pixel, needs you')).backgroundColor).toBe(
      rgb(NEEDS_YOU),
    );
  });

  it('can be a link to its project', async () => {
    await render(
      <RailProject
        projectKey="TUK"
        name="tukod"
        render={<a href="#/projects/p1" />}
      />,
    );

    await expect
      .element(page.getByRole('link', {name: 'tukod'}))
      .toHaveAttribute('href', '#/projects/p1');
  });
});

describe('RailButton', () => {
  it('is named by what it opens, lit while that is shown', async () => {
    await render(<RailButton icon={Settings} label="Settings" open />);

    const settings = page.getByRole('button', {name: 'Settings'});
    await expect.element(settings).toHaveAttribute('aria-current', 'page');
    const badge = settings.element().firstElementChild as Element;
    expect(styleOf(badge).backgroundColor).toBe(rgb(HOVER));
  });
});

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

describe('WindowBar', () => {
  it('holds what is at its start and its cells, its empty parts dragging the window', async () => {
    await render(
      <WindowBar cells={<button type="button">Close</button>}>
        <PageTitle title="Tasks" count={12} />
      </WindowBar>,
    );

    await expect
      .element(page.getByRole('heading', {level: 1, name: 'Tasks'}))
      .toBeVisible();
    await expect.element(page.getByText('12')).toBeVisible();
    const close = page.getByRole('button', {name: 'Close'}).element();
    const bar = page.getByRole('banner').element();
    const region = (el: Element) =>
      styleOf(el).getPropertyValue('-webkit-app-region') ||
      styleOf(el).getPropertyValue('app-region');
    expect(region(bar)).toBe('drag');
    expect(region(close.parentElement as Element)).toBe('no-drag');
  });

  it('goes back from a full page, named by where it goes', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <WindowBar cells={null}>
        <BackButton to="Board" onClick={onClick} />
      </WindowBar>,
    );

    await page.getByRole('button', {name: 'Back to Board'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });
});

describe('ChatHeader', () => {
  const CHATS: ChatChoice[] = [
    {id: 'c3', title: 'Chat 3', status: 'working'},
    {id: 'c2', title: 'Chat 2', status: 'idle'},
  ];

  it('names the chat shown, switches to another, and starts a new one', async () => {
    const onChatChange = vi.fn<(id: string) => void>();
    const onNewChat = vi.fn<() => void>();
    function Kept() {
      const [chatId, setChatId] = useState('c3');
      return (
        <ChatHeader
          chats={CHATS}
          chatId={chatId}
          onChatChange={id => {
            setChatId(id);
            onChatChange(id);
          }}
          onNewChat={onNewChat}
        />
      );
    }
    await render(<Kept />);

    await page.getByRole('button', {name: 'Chat: Chat 3'}).click();
    await page.getByRole('menuitemradio', {name: 'Chat 2, idle'}).click();
    await expect
      .element(page.getByRole('button', {name: 'Chat: Chat 2'}))
      .toBeVisible();
    await page.getByRole('button', {name: 'New chat'}).click();

    expect(onChatChange).toHaveBeenCalledWith('c2');
    expect(onNewChat).toHaveBeenCalledOnce();
  });
});

describe('AppShell', () => {
  it('lays out the rail, the sidebar, the page, and the chat while it is open', async () => {
    await render(
      <AppShell
        rail={
          <Rail>
            <RailProject projectKey="TUK" name="tukod" open />
          </Rail>
        }
        sidebar={
          <Sidebar title="tukod" branch="dev">
            <SidebarItem icon={NotebookText} label="Overview" />
          </Sidebar>
        }
        bar={<WindowBar cells={null} />}
        chat={<p>The chat</p>}
      >
        <p>The page</p>
      </AppShell>,
    );

    await expect
      .element(page.getByRole('navigation', {name: 'Projects'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('navigation', {name: 'tukod pages'}))
      .toHaveTextContent('tukoddevOverview');
    await expect.element(page.getByRole('main')).toHaveTextContent('The page');
    const chat = page.getByRole('complementary', {name: 'Chat'});
    await expect.element(chat).toHaveTextContent('The chat');
    expect(styleOf(chat.element()).width).toBe('360px');
  });

  it('slides the chat in from the right as it opens, and out as it closes', async () => {
    function Docking() {
      const [open, setOpen] = useState(false);
      return (
        <AppShell
          rail={<Rail>{null}</Rail>}
          bar={
            <WindowBar
              cells={
                <button type="button" onClick={() => setOpen(o => !o)}>
                  Chat
                </button>
              }
            />
          }
          chat={open ? <p>The chat</p> : undefined}
        >
          <p>The page</p>
        </AppShell>
      );
    }
    await render(<Docking />);
    const chat = page.getByRole('complementary', {name: 'Chat'});
    const width = () => parseFloat(styleOf(chat.element()).width);

    await page.getByRole('button', {name: 'Chat'}).click();
    await expect.element(chat).toBeInTheDocument();
    expect(width()).toBeLessThan(360);
    await expect.poll(width).toBe(360);

    await page.getByRole('button', {name: 'Chat'}).click();
    await expect.poll(width).toBeLessThan(360);
    await expect.element(chat).not.toBeInTheDocument();
  });

  it('has no chat beside the page while it is closed', async () => {
    await render(
      <AppShell rail={<Rail>{null}</Rail>} bar={<WindowBar cells={null} />}>
        <p>The page</p>
      </AppShell>,
    );

    await expect
      .element(page.getByRole('complementary'))
      .not.toBeInTheDocument();
  });
});
