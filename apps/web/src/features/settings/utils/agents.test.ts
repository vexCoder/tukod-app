import {describe, expect, it} from 'vite-plus/test';
import type {CodingAgent} from '@/lib/api';
import {codingAgents} from '@/testing/fake-backend';
import {
  aboutText,
  badgeOf,
  cliOf,
  defaultsLine,
  optionsNote,
  settingName,
  versionOf,
} from './agents';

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

const none = {mode: null, model: null, effort: null};

describe('badgeOf', () => {
  it('gives the design’s letters, or the first two of an unknown agent’s name', () => {
    const {claude, antigravity} = agents();
    expect(
      [claude, antigravity, {id: 'codex', name: 'Codex'}].map(badgeOf),
    ).toEqual(['CC', 'AG', 'CO']);
  });
});

describe('cliOf', () => {
  it('names the tool each agent runs through, and none for an unknown one', () => {
    const {claude, antigravity} = agents();
    expect([claude, antigravity, {id: 'codex'}].map(cliOf)).toEqual([
      'claude-agent-acp',
      'agy',
      null,
    ]);
  });
});

describe('settingName', () => {
  it('calls Antigravity’s effort its thinking level', () => {
    const {claude, antigravity} = agents();
    expect([
      settingName(claude, 'effort'),
      settingName(antigravity, 'effort'),
      settingName(antigravity, 'model'),
    ]).toEqual(['Effort', 'Thinking level', 'Model']);
  });
});

describe('defaultsLine', () => {
  it('reads Claude Code’s defaults as the design does', () => {
    const {claude} = agents({
      mode: 'auto',
      model: 'opus',
      effort: 'high',
      autoCompact: 400_000,
    });
    expect(defaultsLine(claude)).toBe(
      'Auto · Opus · High effort · auto-compact at 400K',
    );
  });

  it('reads Antigravity’s, which always compacts', () => {
    const {antigravity} = agents(
      {},
      {mode: 'accept-edits', model: 'gemini-4-neon', effort: 'high'},
    );
    expect(defaultsLine(antigravity)).toBe(
      'Accept edits · Gemini 4 Neon · High thinking · always compacts',
    );
  });

  it('says Default for what is left to the agent, and auto-compact auto until it is set', () => {
    const {claude} = agents();
    expect(defaultsLine(claude)).toBe(
      'Default mode · Default model · Default effort · auto-compact auto',
    );
    claude.defaults.autoCompact = 'off';
    expect(defaultsLine(claude)).toBe(
      'Default mode · Default model · Default effort · auto-compact off',
    );
  });

  it('leaves out what the agent offers nothing for, and names a value it no longer offers by its id', () => {
    const {claude} = agents({model: 'claude-fable-4'});
    claude.options!.efforts = [];
    expect(defaultsLine(claude)).toBe(
      'Default mode · claude-fable-4 · auto-compact auto',
    );
  });
});

describe('optionsNote', () => {
  it('says the options are read from Claude Code, and when auto-compact is fixed', () => {
    const {claude} = agents();
    expect(optionsNote(claude, none)).toEqual({
      text: 'Options read from Claude Code. Chats and named agents start from these, and each can pick its own. Auto-compact is fixed when a chat or agent starts.',
      gone: false,
    });
  });

  it('says Antigravity’s are read from its account, and that it always compacts', () => {
    const {antigravity} = agents();
    expect(optionsNote(antigravity, none)).toEqual({
      text: "Options read from your Antigravity account. Chats and named agents start from these, and each can pick its own. Antigravity always compacts, so Auto-compact can't be turned off.",
      gone: false,
    });
  });

  it('says what is used while a value picked is no longer offered', () => {
    const {claude} = agents();
    expect(optionsNote(claude, {...none, model: 'fable-old'})).toEqual({
      text: "Claude Code doesn't offer fable-old any more. Chats and agents left on Default use Claude Code's own default until you pick another.",
      gone: true,
    });
  });
});

describe('versionOf', () => {
  it('gives its program’s name, without an npm scope, and its version', () => {
    const {claude, antigravity} = agents();
    expect([versionOf(claude), versionOf(antigravity)]).toEqual([
      {text: 'claude-agent-acp 0.113.0', known: true},
      {text: 'Antigravity ACP Server 1.5.22', known: true},
    ]);
  });

  it('says why there is none: not installed, or it couldn’t start', () => {
    const {claude, antigravity} = agents();
    expect([
      versionOf({...claude, status: 'missing', version: null}),
      versionOf({...antigravity, status: 'failed', version: null}),
    ]).toEqual([
      {text: 'not installed', known: false},
      {text: "couldn't start", known: false},
    ]);
  });
});

describe('aboutText', () => {
  it('gives tukod’s, its database’s and each agent’s line, as plain text', () => {
    const {claude, antigravity} = agents();
    expect(
      aboutText(
        {
          version: '0.1.0',
          databasePath: 'C:\\tukod\\tukod.db',
          homeDir: 'C:\\tukod',
        },
        [claude, {...antigravity, status: 'missing', version: null}],
      ),
    ).toBe(
      [
        'tukod 0.1.0',
        'Database C:\\tukod\\tukod.db',
        'Claude Code claude-agent-acp 0.113.0',
        'Antigravity not installed',
      ].join('\n'),
    );
  });
});
