// What can be done to a chat from its menu: deleting it, after asking
// (design/tukod.figcraft, Overlays › Dialog — delete chat).
import {ConfirmDialog, type MenuAction} from '@tukod/ui';
import {Trash2} from 'lucide-react';
import {type ReactNode, useState} from 'react';
import {messageOf, type Chat} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {useDeleteChat} from '../api/chats';
import {chatName} from '../utils/name';

export interface ChatActions {
  /** The menu's entries. */
  items: MenuAction[];
  /** The dialog its entry opens; render it once, beside the menu. */
  dialogs: ReactNode;
}

/**
 * A chat's actions. Deleting asks first, and a running turn is stopped
 * before it goes. If the dock showed it, the dock moves to the next chat, or
 * closes when none is left.
 */
export function useChatActions(
  chat: Chat,
  projectId: string,
  chats: readonly Chat[],
): ChatActions {
  const remove = useDeleteChat(projectId);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const docked = useChatDock(s => s.chats[projectId]);
  const dockOpen = useChatDock(s => s.open);
  const show = useChatDock(s => s.show);
  const setOpen = useChatDock(s => s.setOpen);

  const items: MenuAction[] = [
    {
      label: 'Delete chat…',
      icon: Trash2,
      danger: true,
      onSelect: () => {
        setError(null);
        setAsking(true);
      },
    },
  ];

  async function confirm(): Promise<void> {
    setError(null);
    // The dock shows the chat picked, or else the newest.
    const shown = chats.find(c => c.id === docked) ?? chats.at(-1);
    const rest = chats.filter(c => c.id !== chat.id);
    try {
      await remove.mutateAsync({sessionId: chat.id});
      setAsking(false);
      if (dockOpen && shown?.id === chat.id) {
        const at = chats.indexOf(chat);
        const next = rest[at] ?? rest.at(-1);
        if (next) show(projectId, next.id);
        else setOpen(false);
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const dialogs = (
    <ConfirmDialog
      open={asking}
      onOpenChange={open => {
        if (!open) setAsking(false);
      }}
      title="Delete this chat?"
      aside={<span className="text-small text-faint">It can’t be undone.</span>}
      cancelLabel="Keep it"
      confirmLabel="Delete chat"
      confirmKind="danger"
      onConfirm={confirm}
    >
      “{chatName(chat)}” goes, with all its messages: what you asked, Claude
      Code’s replies and the tools it ran. What it changed stays: files in the
      repo, its commits and branches, and the facts and tags it wrote.
      {error && (
        <span role="alert" className="mt-8 block text-small text-failed">
          {error}
        </span>
      )}
    </ConfirmDialog>
  );

  return {items, dialogs};
}
