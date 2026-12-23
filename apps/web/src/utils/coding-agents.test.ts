import {describe, expect, it} from 'vite-plus/test';
import type {CodingAgent} from '@/lib/api';
import {codingAgents} from '@/testing/fake-backend';
import {
  type AutoCompact,
  autoCompactChoices,
  autoCompactFromKey,
  autoCompactKey,
  autoCompactName,
  autoCompactOf,
  autoIdOf,
  choicesOf,
  compactsItself,
  defaultNote,
  goneFromAgent,
  goneFromChat,
  goneFromSettings,
  isGone,
  namedValue,
  nameOf,
  SETTINGS,
  settingsOf,
  shownValue,
  unusableReason,
} from './coding-agents';

/** Claude Code and Antigravity, with Settings' defaults as given. */
function agents(
  claude: Partial<CodingAgent['defaults']> = {},
  antigravity: Partial<CodingAgent['defaults']> = {},
) {
  const [cc, ag] = codingAgents(new Date(0));
  Object.assign(cc!.defaults, claude);
  Object.assign(ag!.defaults, antigravity);
  return {claude: cc!, antigravity: ag!};
}

/** An agent that can't say what it offers. */
const silent = (status: CodingAgent['status']): CodingAgent => ({
  ...agents().antigravity,
  status,
  options: null,
  readAt: null,
});

describe('settingsOf', () => {
  it('lists only the settings the agent offers something for', () => {
    const {claude} = agents();
    claude.options!.efforts = [];

    expect(settingsOf(claude)).toEqual(['mode', 'model']);
    expect(settingsOf(silent('login'))).toEqual([]);
    expect(settingsOf(undefined)).toEqual([]);
  });
});

describe('nameOf and isGone', () => {
  it('names a value in the agent’s words, or by its id once it is no longer offered', () => {
    const {antigravity} = agents();

    expect(nameOf(antigravity, 'model', 'gemini-4-neon')).toBe('Gemini 4 Neon');
    expect(nameOf(antigravity, 'model', 'gemini-3-5-flash')).toBe(
      'gemini-3-5-flash',
    );
    expect([
      isGone(antigravity, 'model', 'gemini-4-neon'),
      isGone(antigravity, 'model', 'gemini-3-5-flash'),
      isGone(antigravity, 'model', null),
      // While it can't say what it offers, nothing is gone.
      isGone(silent('login'), 'model', 'gemini-3-5-flash'),
    ]).toEqual([false, true, false, false]);
  });
});

describe('Auto', () => {
  it('is the agent’s own mode of that name, and its own pick of a model or effort, where it offers one', () => {
    const {claude, antigravity} = agents();
    const idsOf = (agent: typeof claude) =>
      SETTINGS.map(setting => autoIdOf(agent, setting));

    expect(idsOf(claude)).toEqual(['auto', 'default', 'default']);
    expect(idsOf(antigravity)).toEqual(['auto', null, null]);
    expect(choicesOf(claude, 'model').slice(0, 2)).toEqual([
      {id: 'default', name: 'Auto'},
      {id: 'opus', name: 'Opus'},
    ]);
    // A mode called default is one of its modes, not Auto.
    expect(choicesOf(claude, 'mode')[0]).toEqual({id: 'default', name: 'Ask'});
  });

  it('says its setting beside other values, which need no more said', () => {
    expect([namedValue('Auto', 'Model'), namedValue('Opus', 'Model')]).toEqual([
      'Auto model',
      'Opus',
    ]);
  });
});

describe('defaultNote', () => {
  it('says Settings’ value, or Auto while Settings leaves it to the agent', () => {
    const {claude} = agents({model: 'opus', mode: 'claude-fable-4'});

    expect(defaultNote(claude, 'model')).toBe('Opus, from Settings');
    expect(defaultNote(claude, 'effort')).toBe('Auto');
    // Settings' value no longer offered: the agent picks.
    expect(defaultNote(claude, 'mode')).toBe('Auto');
  });
});

describe('shownValue', () => {
  it('shows what was picked, else Settings’ value, else Auto, which says its setting', () => {
    const {claude} = agents({mode: 'auto'});

    expect(shownValue(claude, 'model', 'sonnet')).toEqual({
      label: 'Sonnet',
      picked: true,
      gone: false,
    });
    expect(shownValue(claude, 'mode', null)).toEqual({
      label: 'Auto mode',
      picked: false,
      gone: false,
    });
    expect(shownValue(claude, 'effort', null)).toEqual({
      label: 'Auto effort',
      picked: false,
      gone: false,
    });
    expect(shownValue(claude, 'model', 'claude-fable-4')).toEqual({
      label: 'claude-fable-4',
      picked: true,
      gone: true,
    });
  });
});

describe('auto-compact', () => {
  it('is fixed for Antigravity, which compacts itself', () => {
    expect([
      compactsItself('antigravity'),
      compactsItself('claude-code'),
    ]).toEqual([true, false]);
  });

  it('takes what was picked, else Settings’, else Auto', () => {
    const {claude} = agents();
    const {claude: off} = agents({autoCompact: 'off'});

    expect([
      autoCompactOf(claude, 400_000),
      autoCompactOf(off, null),
      autoCompactOf(off, 'auto'),
      autoCompactOf(claude, null),
    ]).toEqual([400_000, 'off', 'auto', 'auto']);
  });

  it('names each value as Claude Code does', () => {
    expect(
      ['auto', 'off', 1_000_000, 1_500_000, 400_000, 250_000].map(v =>
        autoCompactName(v as AutoCompact),
      ),
    ).toEqual(['Auto', 'Off', '1M', '1.5M', '400K', '250K']);
  });

  it('offers Auto, the token counts from most, then Off, with one set some other way in its place', () => {
    const offered = [
      'auto',
      1_000_000,
      500_000,
      400_000,
      300_000,
      200_000,
      100_000,
      'off',
    ];

    expect(autoCompactChoices(null)).toEqual(offered);
    expect(autoCompactChoices(300_000)).toEqual(offered);
    expect(autoCompactChoices(250_000)).toEqual([
      'auto',
      1_000_000,
      500_000,
      400_000,
      300_000,
      250_000,
      200_000,
      100_000,
      'off',
    ]);
  });

  it('keeps a value as a select holds it, and back', () => {
    expect(
      (['auto', 'off', 400_000] as AutoCompact[]).map(autoCompactKey),
    ).toEqual(['auto', 'off', '400000']);
    expect(['auto', 'off', '400000'].map(autoCompactFromKey)).toEqual([
      'auto',
      'off',
      400_000,
    ]);
  });
});

describe('unusableReason', () => {
  it('says why an agent can’t be used, and nothing for one that runs', () => {
    expect(
      [silent('login'), silent('missing'), silent('failed')].map(
        unusableReason,
      ),
    ).toEqual(['not signed in', 'not installed', "couldn't start"]);
    expect(unusableReason(agents().claude)).toBeNull();
  });
});

describe('a value no longer offered', () => {
  it('says so in Settings, in a named agent and in a chat, with what is used instead', () => {
    const {claude, antigravity} = agents({}, {model: 'gemini-4-neon'});

    expect(goneFromSettings(claude, 'model', 'fable')).toBe(
      "Claude Code doesn't offer Fable any more. Chats and agents left on Default use Auto until you pick another.",
    );
    expect(
      goneFromAgent(antigravity, 'model', 'gemini-3-5-flash', 'Reviewer'),
    ).toBe(
      'Antigravity no longer offers gemini-3-5-flash. Reviewer uses Default · Gemini 4 Neon until you pick another.',
    );
    expect(goneFromChat(antigravity, 'model', 'gemini-3-5-flash')).toBe(
      'gemini-3-5-flash is no longer offered. This chat uses Default · Gemini 4 Neon until you pick another.',
    );
    expect(goneFromChat(claude, 'effort', 'ultra')).toBe(
      'ultra is no longer offered. This chat uses Default · Auto until you pick another.',
    );
  });
});
