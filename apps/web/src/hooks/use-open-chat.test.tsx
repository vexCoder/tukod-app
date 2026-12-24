import {useRouterState} from '@tanstack/react-router';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {type ChatOwner, ownerKey, useChatDock} from '@/stores/chat-dock';
import {renderComponent} from '@/testing/render-component';
import {useOpenChat} from './use-open-chat';

function Opener({owner, chatId}: {owner: ChatOwner; chatId?: string}) {
  const open = useOpenChat();
  const at = useRouterState({select: s => s.location.pathname});
  return (
    <>
      <p>At {at}</p>
      <button onClick={() => open(owner, chatId)}>Open</button>
    </>
  );
}

async function openFrom(
  path: string,
  route: string,
  owner: ChatOwner,
  chatId?: string,
) {
  await renderComponent(() => ({
    ui: <Opener owner={owner} {...(chatId !== undefined && {chatId})} />,
    route,
    path,
  }));
  await page.getByRole('button', {name: 'Open'}).click();
}

const FACTS = '/projects/$projectId/facts';

describe('useOpenChat', () => {
  it('shows it in the dock of the project the page is in, and stays', async () => {
    await openFrom('/projects/p1/facts', FACTS, 'p1', 'c1');

    await expect.poll(() => useChatDock.getState().open).toBe(true);
    expect(useChatDock.getState().chats).toEqual({p1: 'c1'});
    await expect.element(page.getByText('At /projects/p1/facts')).toBeVisible();
  });

  it('opens the dock as it was without a chat', async () => {
    await openFrom('/projects/p1/facts', FACTS, 'p1');

    await expect.poll(() => useChatDock.getState().open).toBe(true);
    expect(useChatDock.getState().chats).toEqual({});
  });

  it.each([
    ['p2', 'At /projects/p1/facts'] as const,
    [null, 'At /projects/p1/facts'] as const,
  ])('leaves the page for one of %s', async (owner, before) => {
    await openFrom('/projects/p1/facts', FACTS, owner, 'c2');

    expect(useChatDock.getState().chats).toEqual({[ownerKey(owner)]: 'c2'});
    await expect.element(page.getByText(before)).not.toBeInTheDocument();
  });
});
