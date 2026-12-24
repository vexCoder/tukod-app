// Deleting a chat, after asking (design/tukod.figcraft, Overlays › Dialog —
// delete chat), from the chat's own menu or a row of its switcher.
import {ConfirmDialog} from '@tukod/ui';
import {type ReactNode, useState} from 'react';
import {messageOf, type Chat} from '@/lib/api';
import {useChatDock} from '@/stores/chat-dock';
import {useDeleteChat} from '../api/chats';
import {chatName} from '../utils/name';

export interface ChatDeletion {
  /** Asks whether to delete the chat. */
  ask: (chat: Chat) => void;
  /** The question; render it once. */
  dialog: ReactNode;
  /** It is asking now. */
  asking: boolean;
}

/**
 * Deletes a project's chats, each after asking; a running turn is stopped
 * before it goes. If the dock showed it, the dock moves to the next newest
 * chat, or closes when none is left. `chats` are newest first; `shownId` is
 * the one the dock shows.
 */
export function useChatDeletion(
  projectId: string | null,
  chats: readonly Chat[],
  shownId: string | undefined,
): ChatDeletion {
  const remove = useDeleteChat(projectId);
  const [asked, setAsked] = useState<Chat | null>(null);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const dockOpen = useChatDock(s => s.open);
  const show = useChatDock(s => s.show);
  const setOpen = useChatDock(s => s.setOpen);

  async function confirm(): Promise<void> {
    if (!asked) return;
    setError(null);
    try {
      await remove.mutateAsync({sessionId: asked.id});
      setAsking(false);
      if (dockOpen && shownId === asked.id) {
        const next = chats.find(c => c.id !== asked.id);
        if (next) show(projectId, next.id);
        else setOpen(false);
      }
    } catch (e) {
      setError(messageOf(e));
    }
  }

  const dialog = (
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
      keeps="What it changed stays: files in the repo, its commits and branches, and the facts and labels it wrote."
      note={
        error && (
          <span role="alert" className="text-small text-failed">
            {error}
          </span>
        )
      }
    >
      “{asked ? chatName(asked) : ''}” goes, with all its messages: what you
      asked, Claude Code’s replies and the tools it ran.
    </ConfirmDialog>
  );

  return {
    ask: chat => {
      setError(null);
      setAsked(chat);
      setAsking(true);
    },
    dialog,
    asking,
  };
}
