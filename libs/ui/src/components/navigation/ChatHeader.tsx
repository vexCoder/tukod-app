import {Button} from '@ui-sdk/react/button';
import {
  Menu,
  MenuContent,
  MenuRadioGroup,
  MenuRadioItem,
  MenuTrigger,
} from '@ui-sdk/react/menu';
import {Check, ChevronDown, MessageSquare, Plus} from 'lucide-react';
import type {ReactNode} from 'react';
import {cn} from '../../utils/cn';
import {type MenuAction, MoreMenu} from '../actions/ActionMenu';
import {Icon} from '../base/Icon';
import {type ChatStatus, Status} from '../marks/Status';

export interface ChatChoice {
  id: string;
  /** Its name, like its first message's first line, or New chat. */
  title: string;
  /** Nothing has been sent in it yet: its name is muted. */
  untitled?: boolean;
  status?: ChatStatus;
}

export interface ChatHeaderProps {
  /** The project's chats, to switch between. */
  chats: readonly ChatChoice[];
  /** The one shown. */
  chatId: string;
  onChatChange: (id: string) => void;
  onNewChat: () => unknown;
  /** How full the chat's context is, before New chat: a ContextChip. */
  context?: ReactNode;
  /** The shown chat's menu, from a `…` before New chat, like Delete chat…. */
  actions?: readonly MenuAction[];
}

/** The docked chat's head: which chat it is, a list to switch, and New chat. */
export function ChatHeader({
  chats,
  chatId,
  onChatChange,
  onNewChat,
  context,
  actions,
}: ChatHeaderProps) {
  const shown = chats.find(c => c.id === chatId);
  return (
    <header className="flex h-chat-header shrink-0 items-center gap-8 border-b border-line pr-8 pl-14">
      <Icon icon={MessageSquare} size={16} className="text-muted" />
      <Menu>
        <MenuTrigger
          aria-label={`Chat: ${shown?.title ?? 'none'}`}
          className="flex min-w-0 cursor-default items-center gap-8 text-body font-semibold text-fg outline-none focus-visible:outline-1 focus-visible:outline-offset-2 focus-visible:outline-accent"
        >
          <span
            title={shown?.title}
            className={cn('truncate', shown?.untitled && 'text-muted')}
          >
            {shown?.title ?? 'No chat'}
          </span>
          <Icon icon={ChevronDown} size={12} className="text-faint" />
        </MenuTrigger>
        <MenuContent
          align="start"
          sideOffset={6}
          className="w-280 border border-edge bg-raised p-4 shadow-dialog outline-none"
        >
          <MenuRadioGroup
            value={chatId}
            onValueChange={next => onChatChange(next)}
          >
            {chats.map(chat => (
              <MenuRadioItem
                key={chat.id}
                value={chat.id}
                closeOnSelect
                aria-label={
                  chat.status ? `${chat.title}, ${chat.status}` : chat.title
                }
                className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none data-checked:text-fg data-highlighted:bg-hover"
              >
                {chat.status && <Status status={chat.status} iconOnly />}
                <span className="flex-1 truncate">{chat.title}</span>
                {chat.id === chatId && (
                  <Icon icon={Check} size={12} className="text-accent" />
                )}
              </MenuRadioItem>
            ))}
          </MenuRadioGroup>
        </MenuContent>
      </Menu>
      <span className="flex-1" />
      {context}
      {actions && actions.length > 0 && (
        <MoreMenu label="Chat actions" actions={actions} />
      )}
      <Button
        aria-label="New chat"
        onClick={onNewChat}
        className="flex size-control cursor-default items-center justify-center text-muted outline-none hover:bg-hover hover:text-fg-soft focus-visible:outline-1 focus-visible:outline-accent"
      >
        <Icon icon={Plus} size={16} />
      </Button>
    </header>
  );
}
