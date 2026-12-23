// How a coding agent's settings read on every screen (handover §8): the
// modes, models and efforts it offers, in its own words; what Default means
// where something is left to Settings; and a value it no longer offers.
import type {CodingAgent, CodingAgentChoice} from '@/lib/api';

/** What a chat, a named agent or Settings can set a coding agent to. */
export type Setting = 'mode' | 'model' | 'effort';

/** The settings, in the order every screen shows them. */
export const SETTINGS: readonly Setting[] = ['mode', 'model', 'effort'];

/** Each setting's name, as a label. */
export const SETTING_NAMES: Record<Setting, string> = {
  mode: 'Mode',
  model: 'Model',
  effort: 'Effort',
};

const LISTS = {mode: 'modes', model: 'models', effort: 'efforts'} as const;

/**
 * The coding agents that always compact their conversations themselves, so
 * there is nothing to set: Antigravity. The agents don't say this of
 * themselves.
 */
const COMPACTS_ITSELF: ReadonlySet<string> = new Set(['antigravity']);

/** What a setting nobody picked reads as: the agent picks. */
export const AUTO = 'Auto';

/**
 * The agents' own word for Auto, by setting: the mode where they decide what
 * needs asking about, which sessions start in, and the model and effort they
 * pick themselves. Some offer none for a model or effort.
 */
const AUTO_IDS: Record<Setting, string> = {
  mode: 'auto',
  model: 'default',
  effort: 'default',
};

/** The choices the agent offers for the setting; none while it can't say. */
export function choicesOf(
  agent: CodingAgent | undefined,
  setting: Setting,
): readonly CodingAgentChoice[] {
  const offered = agent?.options?.[LISTS[setting]] ?? [];
  return offered.map(c =>
    c.id === AUTO_IDS[setting] ? {...c, name: AUTO} : c,
  );
}

/** The agent's own choice that is Auto for the setting; `null` when it offers none. */
export function autoIdOf(
  agent: CodingAgent | undefined,
  setting: Setting,
): string | null {
  const id = AUTO_IDS[setting];
  return choicesOf(agent, setting).some(c => c.id === id) ? id : null;
}

/** A value beside others, so it needs its setting's name with it: `Auto model`, but `Opus`. */
export function namedValue(name: string, noun: string): string {
  return name === AUTO ? `${AUTO} ${noun.toLowerCase()}` : name;
}

/** The settings the agent offers anything for, in order. */
export function settingsOf(agent: CodingAgent | undefined): Setting[] {
  return SETTINGS.filter(setting => choicesOf(agent, setting).length > 0);
}

/** A value's name in the agent's words, or its id when the agent doesn't name it. */
export function nameOf(
  agent: CodingAgent | undefined,
  setting: Setting,
  id: string,
): string {
  return choicesOf(agent, setting).find(c => c.id === id)?.name ?? id;
}

/**
 * The value is set and the agent no longer offers it. While the agent
 * can't say what it offers, nothing counts as gone.
 */
export function isGone(
  agent: CodingAgent | undefined,
  setting: Setting,
  id: string | null,
): boolean {
  if (id === null || !agent?.options) return false;
  return !choicesOf(agent, setting).some(c => c.id === id);
}

/**
 * What Default is for a chat or a named agent: Settings' value in the
 * agent's words, or `null` when Settings leaves it to the agent too, or
 * Settings' value is no longer offered.
 */
export function settingsValue(
  agent: CodingAgent | undefined,
  setting: Setting,
): string | null {
  const id = agent?.defaults[setting] ?? null;
  if (id === null || isGone(agent, setting, id)) return null;
  return nameOf(agent, setting, id);
}

/**
 * What Default stands for, beside it: `Opus, from Settings`, or `Auto` while
 * Settings leaves it to the agent.
 */
export function defaultNote(
  agent: CodingAgent | undefined,
  setting: Setting,
): string {
  const value = settingsValue(agent, setting);
  return value === null ? AUTO : `${value}, from Settings`;
}

/** What Default stands for after `Default ·`: Settings' value, or Auto. */
function defaultValue(agent: CodingAgent | undefined, setting: Setting) {
  return settingsValue(agent, setting) ?? AUTO;
}

/** A chip or a select's value: its words, and whether it was picked or follows Settings. */
export interface ShownValue {
  label: string;
  /** Picked here, not left to Settings. */
  picked: boolean;
  /** Picked here, and the agent no longer offers it. */
  gone: boolean;
}

/**
 * What a chat's or named agent's setting shows: what was picked for it, or
 * Settings' value, or `Auto model` while both leave it to the agent.
 */
export function shownValue(
  agent: CodingAgent | undefined,
  setting: Setting,
  value: string | null,
): ShownValue {
  const noun = SETTING_NAMES[setting];
  if (value !== null) {
    return {
      label: namedValue(nameOf(agent, setting, value), noun),
      picked: true,
      gone: isGone(agent, setting, value),
    };
  }
  return {
    label: namedValue(settingsValue(agent, setting) ?? AUTO, noun),
    picked: false,
    gone: false,
  };
}

/** The agent always compacts its conversations itself: there is no Auto-compact to set. */
export function compactsItself(agentId: string): boolean {
  return COMPACTS_ITSELF.has(agentId);
}

/**
 * When a conversation compacts itself: never; where the agent is tuned to
 * for its model; or once it holds this many tokens.
 */
export type AutoCompact = 'off' | 'auto' | number;

/** What Auto-compact offers, as Claude Code does, then Off. */
const AUTO_COMPACT_CHOICES: readonly AutoCompact[] = [
  'auto',
  1_000_000,
  500_000,
  400_000,
  300_000,
  200_000,
  100_000,
  'off',
];

/**
 * When a chat's or named agent's conversation compacts itself: what was
 * picked for it, or Settings' value, or Auto, as the coding agents start.
 */
export function autoCompactOf(
  agent: CodingAgent | undefined,
  value: AutoCompact | null,
): AutoCompact {
  return value ?? agent?.defaults.autoCompact ?? 'auto';
}

/** An Auto-compact value in words: `Auto`, `Off`, `400K`, `1M` or `1.5M`. */
export function autoCompactName(value: AutoCompact): string {
  if (value === 'auto') return 'Auto';
  if (value === 'off') return 'Off';
  if (value >= 1_000_000) return `${Number((value / 1_000_000).toFixed(2))}M`;
  return `${Math.round(value / 1000)}K`;
}

/**
 * Auto-compact's choices: Auto, the token counts from most, then Off. One
 * set some other way is among them, in its place.
 */
export function autoCompactChoices(value: AutoCompact | null): AutoCompact[] {
  if (
    value === null ||
    typeof value === 'string' ||
    AUTO_COMPACT_CHOICES.includes(value)
  ) {
    return [...AUTO_COMPACT_CHOICES];
  }
  const counts = [
    ...AUTO_COMPACT_CHOICES.filter((c): c is number => typeof c === 'number'),
    value,
  ].sort((a, b) => b - a);
  return ['auto', ...counts, 'off'];
}

/** An Auto-compact value as a select holds it, and back. */
export const autoCompactKey = (value: AutoCompact): string => String(value);
export function autoCompactFromKey(key: string): AutoCompact {
  return key === 'auto' || key === 'off' ? key : Number(key);
}

/** Why a chat or named agent can't use the agent now, in a few words; `null` while it can. */
export function unusableReason(agent: CodingAgent): string | null {
  switch (agent.status) {
    case 'ready':
      return null;
    case 'login':
      return 'not signed in';
    case 'missing':
      return 'not installed';
    case 'failed':
      return "couldn't start";
  }
}

/** Settings' hint under a setting whose value the agent no longer offers. */
export function goneFromSettings(
  agent: CodingAgent,
  setting: Setting,
  id: string,
): string {
  return `${agent.name} doesn't offer ${nameOf(agent, setting, id)} any more. Chats and agents left on Default use Auto until you pick another.`;
}

/** The Agents tab's line when a named agent's value is no longer offered. */
export function goneFromAgent(
  agent: CodingAgent,
  setting: Setting,
  id: string,
  agentName: string,
): string {
  return `${agent.name} no longer offers ${nameOf(agent, setting, id)}. ${agentName} uses Default · ${defaultValue(agent, setting)} until you pick another.`;
}

/** A chat's menu footer when its value is no longer offered. */
export function goneFromChat(
  agent: CodingAgent,
  setting: Setting,
  id: string,
): string {
  return `${nameOf(agent, setting, id)} is no longer offered. This chat uses Default · ${defaultValue(agent, setting)} until you pick another.`;
}
