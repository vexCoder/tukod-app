// How Settings shows a coding agent (handover §8): its badge and command-line
// tool, its defaults in one line, the note under its fields, and its
// version, as Agents and About read them.
import type {About, CodingAgent} from '@/lib/api';
import {
  autoCompactName,
  autoCompactOf,
  compactsItself,
  goneFromSettings,
  isGone,
  nameOf,
  type Setting,
  SETTING_NAMES,
  settingsOf,
} from '@/utils/coding-agents';

/** The letters on each agent's badge, as the design gives them. */
const BADGES: Record<string, string> = {
  'claude-code': 'CC',
  antigravity: 'AG',
};

/** The command-line tool tukod runs each agent through. */
const CLIS: Record<string, string> = {
  'claude-code': 'claude-agent-acp',
  antigravity: 'agy',
};

/** What an agent calls a setting where it differs from the usual name. */
const NAMES: Record<string, Partial<Record<Setting, string>>> = {
  antigravity: {effort: 'Thinking level'},
};

/** Its letters on its badge: `CC`, `AG`, or the first two of its name. */
export function badgeOf(agent: Pick<CodingAgent, 'id' | 'name'>): string {
  return BADGES[agent.id] ?? agent.name.slice(0, 2).toUpperCase();
}

/** The command-line tool tukod runs it through, like `agy`; `null` when unknown. */
export function cliOf(agent: Pick<CodingAgent, 'id'>): string | null {
  return CLIS[agent.id] ?? null;
}

/** A setting's name for this agent, like Antigravity's `Thinking level`. */
export function settingName(
  agent: Pick<CodingAgent, 'id'>,
  setting: Setting,
): string {
  return NAMES[agent.id]?.[setting] ?? SETTING_NAMES[setting];
}

/**
 * Its defaults in one line, as its closed row shows them: `Auto · Opus ·
 * High effort · auto-compact at 400K`. One left to the agent reads
 * `Default mode`.
 */
export function defaultsLine(agent: CodingAgent): string {
  const parts = settingsOf(agent).map(setting => {
    const noun = settingName(agent, setting).split(' ')[0]!.toLowerCase();
    const value = agent.defaults[setting];
    if (value === null) return `Default ${noun}`;
    const name = nameOf(agent, setting, value);
    return setting === 'effort' ? `${name} ${noun}` : name;
  });
  if (compactsItself(agent.id)) parts.push('always compacts');
  else {
    const at = autoCompactOf(agent, null);
    parts.push(
      at === 'auto'
        ? 'auto-compact auto'
        : at === 'off'
          ? 'auto-compact off'
          : `auto-compact at ${autoCompactName(at)}`,
    );
  }
  return parts.join(' · ');
}

/**
 * The line under an agent's fields: where its options come from, or, while a
 * value picked is no longer offered, what is used instead.
 */
export function optionsNote(
  agent: CodingAgent,
  picked: Pick<CodingAgent['defaults'], Setting>,
): {text: string; gone: boolean} {
  const gone = settingsOf(agent).find(s => isGone(agent, s, picked[s]));
  if (gone !== undefined) {
    return {text: goneFromSettings(agent, gone, picked[gone]!), gone: true};
  }
  const start =
    'Chats and named agents start from these, and each can pick its own.';
  const text = compactsItself(agent.id)
    ? `Options read from your ${agent.name} account. ${start} ${agent.name} always compacts, so Auto-compact can't be turned off.`
    : `Options read from ${agent.name}. ${start} Auto-compact is fixed when a chat or agent starts.`;
  return {text, gone: false};
}

/** A program's name without its npm scope: `claude-agent-acp`. */
function programName(name: string): string {
  return name.replace(/^@[^/]+\//, '');
}

/**
 * Its version as About shows it, `claude-agent-acp 0.113.0`, or why there is
 * none: `not installed`, or `couldn't start`.
 */
export function versionOf(agent: CodingAgent): {
  text: string;
  known: boolean;
} {
  if (agent.version !== null) {
    return {
      text: `${programName(agent.version.name)} ${agent.version.version}`,
      known: true,
    };
  }
  return {
    text: agent.status === 'missing' ? 'not installed' : "couldn't start",
    known: false,
  };
}

/** About's rows as plain text, one a line, for a bug report. */
export function aboutText(
  about: About,
  agents: readonly CodingAgent[],
): string {
  return [
    `tukod ${about.version}`,
    `Database ${about.databasePath}`,
    ...agents.map(agent => `${agent.name} ${versionOf(agent).text}`),
  ].join('\n');
}
