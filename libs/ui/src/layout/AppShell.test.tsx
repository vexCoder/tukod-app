import {NotebookText} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../test-layout';
import {styleOf} from '../test-utils';
import {AppShell} from './AppShell';
import {Rail} from './Rail';
import {Sidebar} from './Sidebar';
import {RailProject} from '../components/navigation/RailSlot';
import {SidebarItem} from '../components/navigation/SidebarItem';
import {WindowBar} from '../components/navigation/WindowBar';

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
          <Sidebar title="tukod">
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
      .toHaveTextContent('tukodOverview');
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

  it('keeps the chat inside its 1px divider, which nothing it holds covers', async () => {
    await page.viewport(1400, 800);
    await render(<Resizing />);
    const chat = page.getByRole('complementary', {name: 'Chat'});
    const content = page.getByTestId('chat-content');
    await expect.poll(() => box(chat.element()).width).toBe(360);

    const dock = box(chat.element());
    const inside = box(content.element());
    // The divider is the dock's first pixel; the chat starts after it.
    expect(styleOf(chat.element()).borderLeftWidth).toBe('1px');
    expect(inside.left).toBe(dock.left + 1);
    expect(inside.width).toBe(359);
    const onDivider = document.elementFromPoint(
      dock.left + 0.5,
      dock.top + 200,
    );
    expect(content.element().contains(onDivider)).toBe(false);
  });

  it("slides the chat itself in with the dock's edge, never squeezing it or spilling over the page", async () => {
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
          chat={open ? <ChatContent /> : undefined}
        >
          <p>The page</p>
        </AppShell>
      );
    }
    await page.viewport(1400, 800);
    await render(<Docking />);
    const chat = page.getByRole('complementary', {name: 'Chat'});

    await page.getByRole('button', {name: 'Chat'}).click();
    await expect.element(chat).toBeInTheDocument();
    // Partway in: wide enough to look at, not yet all the way.
    await expect
      .poll(() => box(chat.element()).width, {interval: 5})
      .toBeGreaterThan(40);
    const dock = box(chat.element());
    expect(dock.width).toBeLessThan(360);
    const content = page.getByTestId('chat-content').element();

    // It keeps its full width and moves with the dock's edge, just inside
    // the divider; the part not in yet is past the window's right.
    expect(box(content).width).toBe(359);
    expect(box(content).left).toBe(dock.left + 1);
    expect(box(content).right).toBeGreaterThan(dock.right);
    const y = dock.top + 200;
    expect(content.contains(document.elementFromPoint(dock.left - 4, y))).toBe(
      false,
    );
    expect(content.contains(document.elementFromPoint(dock.left + 3, y))).toBe(
      true,
    );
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

  it('resizes the chat from its left edge, between 320 and 640, back to 360 on a double-click', async () => {
    await page.viewport(1400, 800);
    await render(<Resizing />);
    const chat = page.getByRole('complementary', {name: 'Chat'});
    const edge = page.getByRole('separator', {name: 'Chat width'});
    await expect.poll(() => box(chat.element()).width).toBe(360);

    dragEdge(edge.element(), -100);
    await expect.poll(() => box(chat.element()).width).toBe(460);
    dragEdge(edge.element(), -1000);
    await expect.poll(() => box(chat.element()).width).toBe(640);
    dragEdge(edge.element(), 1000);
    await expect.poll(() => box(chat.element()).width).toBe(320);
    await edge.dblClick();

    await expect.poll(() => box(chat.element()).width).toBe(360);
    await expect.element(edge).toHaveAttribute('aria-valuenow', '360');
  });

  it('keeps the page at least 480 wide, however far the chat is dragged', async () => {
    await page.viewport(1000, 800);
    await render(<Resizing />);
    const edge = page.getByRole('separator', {name: 'Chat width'});
    await expect.element(edge).toBeVisible();

    dragEdge(edge.element(), -600);

    await expect
      .poll(() => box(page.getByRole('main').element()).width)
      .toBe(480);
  });
});

/** The shell keeping the chat's width as its edge sets it. */
function Resizing() {
  const [width, setWidth] = useState(360);
  return (
    <AppShell
      rail={<nav aria-label="Projects" />}
      bar={<WindowBar cells={null} />}
      chat={<ChatContent />}
      chatWidth={width}
      onChatWidthChange={setWidth}
    >
      <p>The page</p>
    </AppShell>
  );
}

/** A chat that fills the dock, painted so it shows wherever it reaches. */
function ChatContent() {
  return (
    <div data-testid="chat-content" className="h-full bg-raised">
      The chat
    </div>
  );
}

/** Drags the edge `by` pixels sideways with the left button, as a mouse would. */
function dragEdge(edge: Element, by: number): void {
  const at = edge.getBoundingClientRect();
  const x = at.left + at.width / 2;
  const y = at.top + 100;
  const fire = (type: string, clientX: number) =>
    edge.dispatchEvent(
      new PointerEvent(type, {
        bubbles: true,
        button: 0,
        buttons: type === 'pointerup' ? 0 : 1,
        pointerId: 1,
        clientX,
        clientY: y,
      }),
    );
  fire('pointerdown', x);
  fire('pointermove', x + by / 2);
  fire('pointermove', x + by);
  fire('pointerup', x + by);
}
