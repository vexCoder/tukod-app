import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {type ChatChoice, ChatHeader} from './ChatHeader';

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
});
