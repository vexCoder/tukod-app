import {NotebookText} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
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
