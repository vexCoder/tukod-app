import {AgentLogo, cn, Icon} from '@tukod/ui';
import {LogIn, TriangleAlert} from 'lucide-react';
import {Fragment} from 'react';
import type {Chat, CodingAgent} from '@/lib/api';
import {
  type AutoCompact,
  autoCompactChoices,
  autoCompactName,
  autoCompactOf,
  choicesOf,
  compactsItself,
  defaultNote,
  goneFromChat,
  nameOf,
  type Setting,
  SETTING_NAMES,
  settingsOf,
  shownValue,
  unusableReason,
} from '@/utils/coding-agents';
import type {ChatChanges} from '../api/chats';
import {
  ChipMenu,
  MenuChoice,
  MenuFoot,
  MenuHead,
  MenuLine,
  MenuList,
} from './ChipMenu';

/** How much a chip gives way when the line is short: Model first, then Mode. */
const SHRINK: Record<Setting, string> = {
  mode: 'shrink-[2]',
  model: 'shrink-[3]',
  effort: 'shrink',
};

export interface ChatOptionsProps {
  chat: Chat;
  /** Every coding agent, as Settings reads them. */
  agents: readonly CodingAgent[];
  /** Its first message is sent: its coding agent can't change now. */
  started: boolean;
  onChange: (changes: ChatChanges) => unknown;
  /** Opens Settings, where an agent that isn't signed in logs in. */
  onLogIn?: () => unknown;
}

/**
 * The composer's chips (handover §8): the chat's coding agent and when it
 * auto-compacts until its first message, then the mode, model and effort
 * that agent offers, each following Settings until one is picked for the
 * chat. They never wrap: labels truncate instead.
 */
export function ChatOptions({
  chat,
  agents,
  started,
  onChange,
  onLogIn,
}: ChatOptionsProps) {
  const agent = agents.find(a => a.id === chat.agent);
  return (
    <div
      role="group"
      aria-label="Chat settings"
      // Its labels truncate to fit: they never make the dock wider.
      className="flex min-w-0 flex-nowrap items-center gap-2 overflow-hidden [contain:inline-size]"
    >
      {!started && (
        <AgentChip
          chat={chat}
          agents={agents}
          agent={agent}
          onChange={onChange}
          onLogIn={onLogIn}
        />
      )}
      {!started && !compactsItself(chat.agent) && (
        <AutoCompactChip
          agent={agent}
          value={chat.autoCompact}
          onChange={autoCompact => onChange({autoCompact})}
        />
      )}
      {settingsOf(agent).map(setting => (
        <OptionChip
          key={setting}
          agent={agent!}
          setting={setting}
          value={chat[setting]}
          onChange={value => onChange({[setting]: value})}
        />
      ))}
    </div>
  );
}

/** The chat's coding agent: the ones that can't run now are there, faint, with why. */
function AgentChip({
  chat,
  agents,
  agent,
  onChange,
  onLogIn,
}: {
  chat: Chat;
  agents: readonly CodingAgent[];
  agent: CodingAgent | undefined;
  onChange: (changes: ChatChanges) => unknown;
  onLogIn?: () => unknown;
}) {
  return (
    <ChipMenu
      label="Coding agent"
      value={agent?.name ?? chat.agent}
      width={248}
      whole
    >
      {close => (
        <>
          <MenuHead>Coding agent</MenuHead>
          <MenuList>
            {agents.map(a => {
              const reason = unusableReason(a);
              return (
                <Fragment key={a.id}>
                  <MenuChoice
                    label={a.name}
                    icon={<AgentLogo agent={a.id} />}
                    note={
                      reason === null ? undefined : (
                        <span
                          className={
                            a.status === 'login' ? 'text-needs-you' : undefined
                          }
                        >
                          {reason}
                        </span>
                      )
                    }
                    checked={a.id === chat.agent}
                    disabled={reason !== null}
                    onPick={() => {
                      close();
                      if (a.id === chat.agent) return;
                      // Another agent offers its own: each starts on Settings'.
                      void onChange({
                        agent: a.id,
                        mode: null,
                        model: null,
                        effort: null,
                        autoCompact: null,
                      });
                    }}
                  />
                  {a.status === 'login' && onLogIn && (
                    <button
                      type="button"
                      role="menuitem"
                      tabIndex={-1}
                      onClick={() => {
                        close();
                        void onLogIn();
                      }}
                      className="flex h-28 shrink-0 cursor-default items-center gap-8 pr-10 pl-32 text-left text-small text-muted outline-none hover:bg-hover hover:text-fg-soft focus-visible:bg-hover"
                    >
                      <Icon icon={LogIn} size={12} />
                      Log in in Settings
                    </button>
                  )}
                </Fragment>
              );
            })}
          </MenuList>
          <MenuLine />
          <MenuFoot>
            Set when the chat starts. After the first message, start a new chat
            to use another agent.
          </MenuFoot>
        </>
      )}
    </ChipMenu>
  );
}

/**
 * When the chat's conversation compacts itself, as Claude Code offers it:
 * Default first, which follows Settings, then Auto, the token counts and Off.
 */
function AutoCompactChip({
  agent,
  value,
  onChange,
}: {
  agent: CodingAgent | undefined;
  value: AutoCompact | null;
  onChange: (value: AutoCompact | null) => unknown;
}) {
  const fromSettings = agent?.defaults.autoCompact ?? null;
  const at = autoCompactOf(agent, value);
  return (
    <ChipMenu
      label="Auto-compact"
      value={autoCompactName(at)}
      shown={at === 'auto' ? 'Auto-compact' : undefined}
      quiet={value === null}
      className="shrink"
    >
      {close => {
        const pick = (next: AutoCompact | null) => {
          close();
          if (next !== value) void onChange(next);
        };
        return (
          <>
            <MenuHead>Auto-compact at</MenuHead>
            <MenuChoice
              label="Default"
              note={
                fromSettings === null
                  ? 'Auto'
                  : `${autoCompactName(fromSettings)}, from Settings`
              }
              checked={value === null}
              onPick={() => pick(null)}
            />
            <MenuLine />
            <MenuList>
              {autoCompactChoices(value).map(c => (
                <MenuChoice
                  key={c}
                  label={autoCompactName(c)}
                  note={c === 'auto' ? 'Recommended' : undefined}
                  checked={c === value}
                  onPick={() => pick(c)}
                />
              ))}
            </MenuList>
            <MenuLine />
            <MenuFoot>
              Set when the chat starts. Auto compacts where{' '}
              {agent?.name ?? 'the agent'} is tuned to for its model.
            </MenuFoot>
          </>
        );
      }}
    </ChipMenu>
  );
}

/**
 * A mode, model or effort, as the chat's agent offers them: Default first,
 * which follows Settings, then the agent's own values.
 */
function OptionChip({
  agent,
  setting,
  value,
  onChange,
}: {
  agent: CodingAgent;
  setting: Setting;
  value: string | null;
  onChange: (value: string | null) => unknown;
}) {
  const shown = shownValue(agent, setting, value);
  const choices = choicesOf(agent, setting);
  return (
    <ChipMenu
      label={SETTING_NAMES[setting]}
      value={shown.label}
      quiet={!shown.picked}
      warn={shown.gone}
      className={cn(SHRINK[setting])}
    >
      {close => {
        const pick = (next: string | null) => {
          close();
          if (next !== value) void onChange(next);
        };
        return (
          <>
            <MenuHead>
              {SETTING_NAMES[setting]} · read from {agent.name}
            </MenuHead>
            <MenuChoice
              label="Default"
              note={defaultNote(agent, setting)}
              checked={value === null}
              onPick={() => pick(null)}
            />
            <MenuLine />
            <MenuList>
              {choices.map(c => (
                <MenuChoice
                  key={c.id}
                  label={c.name}
                  checked={c.id === value}
                  onPick={() => pick(c.id)}
                />
              ))}
              {shown.gone && value !== null && (
                <MenuChoice
                  label={nameOf(agent, setting, value)}
                  icon={
                    <Icon
                      icon={TriangleAlert}
                      size={12}
                      className="text-needs-you"
                    />
                  }
                  note={
                    <span className="text-needs-you">no longer offered</span>
                  }
                  checked
                  onPick={() => close()}
                />
              )}
            </MenuList>
            <MenuLine />
            <MenuFoot>
              {shown.gone && value !== null
                ? goneFromChat(agent, setting, value)
                : 'Applies from your next message.'}
            </MenuFoot>
          </>
        );
      }}
    </ChipMenu>
  );
}
