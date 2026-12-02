import {Button} from '@ui-sdk/react/button';
import {
  Command,
  CommandInput,
  CommandItem,
  CommandList,
} from '@ui-sdk/react/command';
import {
  Popover,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from '@ui-sdk/react/popover';
import {Check, ChevronDown, MessageSquare, Plus, Search} from 'lucide-react';
import {type ReactNode, type SyntheticEvent, useState} from 'react';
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
  /** When something last happened in it, like `12m`, faint at the row's end. */
  when?: string;
}

export interface ChatHeaderProps {
  /** The project's chats, to switch between, newest activity first. */
  chats: readonly ChatChoice[];
  /** The one shown. */
  chatId: string;
  onChatChange: (id: string) => void;
  /** From the head's + and the switcher's New chat. */
  onNewChat: () => unknown;
  /** How full the chat's context is, before its menu: a ContextChip. */
  context?: ReactNode;
  /** The shown chat's menu, from a `…` before New chat, like Delete this chat…. */
  actions?: readonly MenuAction[];
  /** A chat's menu on its row in the switcher, from its `…`, like Delete chat…. */
  chatActions?: (chat: ChatChoice) => readonly MenuAction[];
  /** The switcher opened or closed. */
  onSwitcherOpenChange?: (open: boolean) => void;
}

/** The switcher's own row, which isn't a chat. */
const NEW_CHAT = '\u0000new-chat';

/** The chats whose names have the words typed, anywhere in them, in their order. */
function found(
  chats: readonly ChatChoice[],
  query: string,
): readonly ChatChoice[] {
  const words = query.trim().toLowerCase();
  if (words === '') return chats;
  return chats.filter(chat => chat.title.toLowerCase().includes(words));
}

/** Keeps a press or a key on a row's `…`, or on its menu, from choosing the row. */
const keep = (event: SyntheticEvent) => event.stopPropagation();

/**
 * The docked chat's head: which chat it is, as the button that drops the
 * switcher; how full its context is; its menu; and New chat.
 */
export function ChatHeader({
  chats,
  chatId,
  onChatChange,
  onNewChat,
  context,
  actions,
  chatActions,
  onSwitcherOpenChange,
}: ChatHeaderProps) {
  const [head, setHead] = useState<HTMLElement | null>(null);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const shown = chats.find(c => c.id === chatId);

  function openChange(next: boolean): void {
    setOpen(next);
    if (!next) setQuery('');
    onSwitcherOpenChange?.(next);
  }

  function pick(value: string): void {
    openChange(false);
    if (value === NEW_CHAT) void onNewChat();
    else if (value !== chatId) onChatChange(value);
  }

  return (
    <header
      ref={setHead}
      className="flex h-chat-header shrink-0 items-center gap-8 border-b border-line pr-8 pl-14"
    >
      <Icon icon={MessageSquare} size={16} className="text-muted" />
      <Popover open={open} onOpenChange={openChange}>
        <PopoverTrigger
          aria-label={`Chat: ${shown?.title ?? 'none'}`}
          className="group -mx-6 flex h-28 min-w-0 cursor-default items-center gap-8 px-6 text-body font-semibold text-fg outline-none transition-colors duration-120 hover:bg-hover focus-visible:outline-1 focus-visible:outline-accent data-open:bg-hover"
        >
          <span
            title={shown?.title}
            className={cn(
              'truncate',
              shown?.untitled && 'text-muted group-data-open:text-fg',
            )}
          >
            {shown?.title ?? 'No chat'}
          </span>
          <Icon
            icon={ChevronDown}
            size={12}
            className="text-faint transition-transform duration-120 group-data-open:rotate-180"
          />
        </PopoverTrigger>
        <PopoverContent
          anchor={head}
          side="bottom"
          align="start"
          alignOffset={8}
          sideOffset={4}
          initialFocus="input"
          className="flex max-h-(--available-height) w-[calc(var(--anchor-width)-16px)] flex-col border border-edge bg-raised shadow-[0_10px_28px_#00000099] outline-none origin-(--transform-origin) transition-[opacity,scale] duration-180 ease-out data-starting-style:scale-95 data-starting-style:opacity-0 data-ending-style:scale-95 data-ending-style:opacity-0 data-ending-style:duration-120 data-ending-style:ease-in"
        >
          <PopoverTitle className="sr-only">Chats</PopoverTitle>
          <Command
            filter={false}
            defaultValue={chatId}
            query={query}
            onQueryChange={setQuery}
            onAction={pick}
            className="flex min-h-0 flex-col"
          >
            <div className="flex shrink-0 items-center gap-8 border-b border-line px-10 py-8">
              <Icon icon={Search} size={14} className="text-faint" />
              <CommandInput
                aria-label="Find a chat"
                placeholder="Find a chat…"
                onKeyDown={event => {
                  // Esc closes, whatever was typed.
                  if (event.key !== 'Escape') return;
                  event.preventDefault();
                  openChange(false);
                }}
                className="min-w-0 flex-1 bg-transparent text-body text-fg outline-none placeholder:text-faint"
              />
            </div>
            <CommandList className="flex min-h-0 flex-col">
              <div className="shrink-0 p-4">
                <CommandItem
                  value={NEW_CHAT}
                  label="New chat"
                  className="flex h-28 cursor-default items-center gap-8 px-8 text-body text-fg-soft outline-none transition-colors duration-120 data-highlighted:bg-hover"
                >
                  <Icon icon={Plus} size={14} className="text-muted" />
                  New chat
                </CommandItem>
              </div>
              <div className="h-1 shrink-0 bg-line" />
              <div className="min-h-0 overflow-y-auto p-4">
                {found(chats, query).map(chat => (
                  <ChatRow
                    key={chat.id}
                    chat={chat}
                    current={chat.id === chatId}
                    actions={chatActions?.(chat)}
                  />
                ))}
              </div>
            </CommandList>
          </Command>
        </PopoverContent>
      </Popover>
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

interface ChatRowProps {
  chat: ChatChoice;
  /** It is the chat shown. */
  current: boolean;
  actions: readonly MenuAction[] | undefined;
}

/**
 * A chat in the switcher: what it is doing, its name, and when it last did
 * something; lit, a `…` for its menu takes the time's place.
 */
function ChatRow({chat, current, actions}: ChatRowProps) {
  const menu = actions !== undefined && actions.length > 0;
  return (
    <CommandItem
      value={chat.id}
      label={chat.title}
      aria-label={[chat.title, chat.status, current && 'shown']
        .filter(Boolean)
        .join(', ')}
      aria-current={current ? 'true' : undefined}
      className="group flex h-28 cursor-default items-center gap-8 pr-4 pl-8 text-body outline-none transition-colors duration-120 data-highlighted:bg-hover"
    >
      {chat.status ? (
        <Status status={chat.status} iconOnly />
      ) : (
        <Icon icon={MessageSquare} size={14} className="text-faint" />
      )}
      <span
        title={chat.title}
        className={cn(
          'min-w-0 truncate',
          current ? 'text-fg' : chat.untitled ? 'text-muted' : 'text-fg-soft',
        )}
      >
        {chat.title}
      </span>
      {current && (
        <Icon
          icon={Check}
          size={12}
          label="shown"
          className="-ml-2 text-accent"
        />
      )}
      <span className="flex-1" />
      <span className="flex w-32 shrink-0 items-center justify-end">
        {chat.when && (
          <span
            className={cn(
              'text-small text-faint',
              menu &&
                'group-data-highlighted:hidden group-has-data-open:hidden',
            )}
          >
            {chat.when}
          </span>
        )}
        {menu && (
          // Its presses and keys, and its menu's, stay off the row.
          <span
            onClick={keep}
            onPointerDown={keep}
            onPointerUp={keep}
            onMouseDown={keep}
            onMouseUp={keep}
            onKeyDown={keep}
            className="hidden group-data-highlighted:inline-flex group-has-data-open:inline-flex"
          >
            <MoreMenu
              small
              label={`${chat.title}’s actions`}
              actions={actions}
            />
          </span>
        )}
      </span>
    </CommandItem>
  );
}
