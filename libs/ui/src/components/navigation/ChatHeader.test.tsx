import {useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Trash2} from 'lucide-react';
import {box} from '../../test-layout';
import {rgb, styleOf} from '../../test-utils';
import {type ChatChoice, ChatHeader, type ChatHeaderProps} from './ChatHeader';

const PRIMARY = '#e6e6e8';
const SECONDARY = '#c6c7cc';
const MUTED = '#8a8b91';
const FAINT = '#5a5b61';

// Newest activity first, as the dock lists them.
const CHATS: ChatChoice[] = [
  {id: 'c3', title: 'Plan the deploy', status: 'working', when: 'now'},
  {id: 'c4', title: 'New chat', untitled: true, status: 'idle', when: '2m'},
  {id: 'c2', title: 'Review notes', status: 'waiting', when: '3h'},
  {id: 'c1', title: 'Fix the deploy script', status: 'idle', when: '2d'},
];

/** The head in a 360 dock, keeping the chat picked. */
function Dock(props: Partial<ChatHeaderProps>) {
  const [chatId, setChatId] = useState(props.chatId ?? 'c3');
  return (
    <div className="ml-200 w-360" data-testid="dock">
      <ChatHeader
        chats={CHATS}
        onNewChat={() => {}}
        {...props}
        chatId={chatId}
        onChatChange={id => {
          setChatId(id);
          props.onChatChange?.(id);
        }}
      />
    </div>
  );
}

const switcher = () => page.getByRole('dialog', {name: 'Chats'});
const find = () => page.getByRole('combobox', {name: 'Find a chat'});
const options = () =>
  switcher()
    .getByRole('option')
    .elements()
    .map(o => o.getAttribute('aria-label') ?? o.textContent);

// Room for the whole dock: in less, its list moves over to fit.
beforeEach(async () => {
  await page.viewport(1280, 720);
});

describe('ChatHeader', () => {
  it('drops the switcher from the chat’s name, and picks another chat from it', async () => {
    const onChatChange = vi.fn<(id: string) => void>();
    await render(<Dock onChatChange={onChatChange} />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();
    await expect.element(find()).toHaveFocus();
    await switcher()
      .getByRole('option', {name: 'Review notes, waiting'})
      .click();

    expect(onChatChange).toHaveBeenCalledWith('c2');
    await expect.element(switcher()).not.toBeInTheDocument();
    await expect
      .element(page.getByRole('button', {name: 'Chat: Review notes'}))
      .toBeVisible();
  });

  it('lists New chat, then the chats as given, newest first, the one shown ticked', async () => {
    await render(<Dock />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();

    expect(options()).toEqual([
      'New chat',
      'Plan the deploy, working, shown',
      'New chat, idle',
      'Review notes, waiting',
      'Fix the deploy script, idle',
    ]);
    const shown = switcher().getByRole('option', {name: /shown/});
    await expect.element(shown.getByRole('img', {name: 'shown'})).toBeVisible();
    expect(
      switcher()
        .getByRole('option', {name: 'Review notes, waiting'})
        .getByRole('img', {name: 'shown'})
        .elements(),
    ).toEqual([]);
    await expect.element(shown).toHaveTextContent('Plan the deploynow');
  });

  it('shows the chat shown bright, others softer, and blank ones muted', async () => {
    await render(<Dock />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();

    const name = (option: string) =>
      switcher()
        .getByRole('option', {name: option})
        .element()
        .querySelector('[title]')!;
    expect(styleOf(name('Plan the deploy, working, shown')).color).toBe(
      rgb(PRIMARY),
    );
    expect(styleOf(name('Review notes, waiting')).color).toBe(rgb(SECONDARY));
    expect(styleOf(name('New chat, idle')).color).toBe(rgb(MUTED));
    expect(
      styleOf(switcher().getByText('3h', {exact: true}).element()).color,
    ).toBe(rgb(FAINT));
  });

  it('finds chats by any part of their name, keeping New chat', async () => {
    await render(<Dock />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();
    await find().fill('DEPLOY');
    await expect
      .poll(options)
      .toEqual([
        'New chat',
        'Plan the deploy, working, shown',
        'Fix the deploy script, idle',
      ]);
    await find().fill('notes');

    await expect.poll(options).toEqual(['New chat', 'Review notes, waiting']);
  });

  it('moves with ↑ and ↓, opens with Enter, and closes with Esc', async () => {
    const onChatChange = vi.fn<(id: string) => void>();
    await render(<Dock onChatChange={onChatChange} />);
    const name = page.getByRole('button', {name: /^Chat: /});

    await name.click();
    await expect.element(find()).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{ArrowUp}{Enter}');
    expect(onChatChange).toHaveBeenLastCalledWith('c4');
    await expect.element(switcher()).not.toBeInTheDocument();

    await name.click();
    await find().fill('notes');
    await userEvent.keyboard('{Escape}');

    await expect.element(switcher()).not.toBeInTheDocument();
    expect(onChatChange).toHaveBeenCalledOnce();
  });

  it('starts a new chat from the switcher’s New chat, as from the head’s +', async () => {
    const onNewChat = vi.fn<() => void>();
    const onChatChange = vi.fn<(id: string) => void>();
    await render(<Dock onNewChat={onNewChat} onChatChange={onChatChange} />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();
    await switcher()
      .getByRole('option', {name: 'New chat', exact: true})
      .click();
    await expect.element(switcher()).not.toBeInTheDocument();
    await page.getByRole('button', {name: 'New chat', exact: true}).click();

    expect(onNewChat).toHaveBeenCalledTimes(2);
    expect(onChatChange).not.toHaveBeenCalled();
  });

  it('drops 8 in from the dock’s left edge, 4 under the head, 16 narrower than the dock', async () => {
    await render(<Dock />);

    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();

    const dock = box(page.getByTestId('dock').element());
    const head = box(page.getByRole('banner').element());
    const list = () => box(switcher().element());
    // Once it has been placed and has scaled out.
    await expect
      .poll(() => ({
        width: list().width,
        left: list().left - dock.left,
        top: list().top - head.bottom,
      }))
      .toEqual({width: 344, left: 8, top: 4});
  });

  it('swaps a lit row’s time for its …, whose menu acts on that chat and leaves the shown one', async () => {
    const onDelete = vi.fn<(id: string) => void>();
    const onChatChange = vi.fn<(id: string) => void>();
    await render(
      <Dock
        onChatChange={onChatChange}
        chatActions={chat => [
          {
            label: 'Delete chat…',
            icon: Trash2,
            danger: true,
            onSelect: () => onDelete(chat.id),
          },
        ]}
      />,
    );
    await page.getByRole('button', {name: 'Chat: Plan the deploy'}).click();
    const row = switcher().getByRole('option', {name: 'Review notes, waiting'});
    const more = row.getByRole('button', {name: 'Review notes’s actions'});

    await expect.element(row.getByText('3h')).toBeVisible();
    await row.hover();
    await expect.element(row.getByText('3h')).not.toBeVisible();
    await expect.element(more).toBeVisible();
    // Once the list has scaled out.
    await expect.poll(() => box(more.element()).width).toBe(22);
    await more.click();
    await page.getByRole('menuitem', {name: 'Delete chat…'}).click();

    expect(onDelete).toHaveBeenCalledWith('c2');
    expect(onChatChange).not.toHaveBeenCalled();
  });

  it('shows how full the chat’s context is, just before New chat', async () => {
    await render(
      <ChatHeader
        chats={[{id: 'c1', title: 'Chat 1'}]}
        chatId="c1"
        onChatChange={() => {}}
        onNewChat={() => {}}
        context={<button type="button">Context, 2% used</button>}
      />,
    );

    const context = page.getByRole('button', {name: 'Context, 2% used'});
    await expect.element(context).toBeVisible();
    expect(context.element().nextElementSibling).toBe(
      page.getByRole('button', {name: 'New chat'}).element(),
    );
  });

  it('opens the shown chat’s menu from its …, before New chat', async () => {
    const onDelete = vi.fn<() => void>();
    await render(
      <ChatHeader
        chats={[{id: 'c1', title: 'Plan the deploy'}]}
        chatId="c1"
        onChatChange={() => {}}
        onNewChat={() => {}}
        actions={[
          {
            label: 'Delete this chat…',
            icon: Trash2,
            danger: true,
            onSelect: onDelete,
          },
        ]}
      />,
    );
    const more = page.getByRole('button', {name: 'Chat actions'});
    const add = page.getByRole('button', {name: 'New chat'});

    expect(more.element().getBoundingClientRect().right).toBeLessThanOrEqual(
      add.element().getBoundingClientRect().left,
    );
    await more.click();
    await page.getByRole('menuitem', {name: 'Delete this chat…'}).click();

    expect(onDelete).toHaveBeenCalledOnce();
  });

  it('mutes the name of a chat nothing has been sent in yet', async () => {
    await render(
      <ChatHeader
        chats={[{id: 'c1', title: 'New chat', untitled: true}]}
        chatId="c1"
        onChatChange={() => {}}
        onNewChat={() => {}}
      />,
    );

    expect(
      getComputedStyle(page.getByText('New chat', {exact: true}).element())
        .color,
    ).toBe(rgb(MUTED));
  });
});
