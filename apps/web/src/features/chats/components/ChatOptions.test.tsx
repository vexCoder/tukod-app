import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {Chat, CodingAgent} from '@/lib/api';
import {codingAgents} from '@/testing/fake-backend';
import type {ChatChanges} from '../api/chats';
import {ChatOptions} from './ChatOptions';

/** A chat with nothing picked, on Claude Code unless `fields` says. */
function chatWith(fields: Partial<Chat> = {}): Chat {
  return {
    id: 'chat-1',
    projectId: 'project-1',
    taskId: null,
    story: false,
    agentId: null,
    agent: 'claude-code',
    agentSessionId: null,
    clearedAt: null,
    mode: null,
    model: null,
    effort: null,
    autoCompact: null,
    told: null,
    status: 'idle',
    queued: [],
    title: null,
    createdAt: new Date(0),
    updatedAt: new Date(0),
    ...fields,
  };
}

/** The coding agents, Claude Code's defaults set in Settings as `claude` says. */
function agentsWith(
  claude: Partial<CodingAgent['defaults']> = {},
  change?: (agents: CodingAgent[]) => void,
): CodingAgent[] {
  const agents = codingAgents();
  Object.assign(agents[0]!.defaults, claude);
  change?.(agents);
  return agents;
}

async function show(
  chat: Chat,
  agents: CodingAgent[] = agentsWith(),
  started = false,
) {
  const onChange = vi.fn<(changes: ChatChanges) => void>();
  const onLogIn = vi.fn<() => void>();
  await render(
    <div style={{width: 333}}>
      <ChatOptions
        chat={chat}
        agents={agents}
        started={started}
        onChange={onChange}
        onLogIn={onLogIn}
      />
    </div>,
  );
  return {onChange, onLogIn};
}

const chips = () =>
  page
    .getByRole('group', {name: 'Chat settings'})
    .getByRole('button')
    .elements()
    .map(e => e.getAttribute('aria-label'));
const chip = (name: string) => page.getByRole('button', {name, exact: true});
const menu = (name: string) => page.getByRole('menu', {name});
const choices = (name: string) =>
  menu(name)
    .getByRole('menuitemradio')
    .elements()
    .map(e => e.textContent);

const MUTED = 'rgb(138, 139, 145)';
const SOFT = 'rgb(198, 199, 204)';

describe('ChatOptions', () => {
  it('shows the coding agent and when it auto-compacts, then the mode, model and effort it offers, quiet while they follow Settings', async () => {
    await show(chatWith({model: 'sonnet'}), agentsWith({mode: 'auto'}));

    expect(chips()).toEqual([
      'Coding agent: Claude Code',
      'Auto-compact: Auto',
      'Mode: Auto mode',
      'Model: Sonnet',
      'Effort: Auto effort',
    ]);
    expect(getComputedStyle(chip('Mode: Auto mode').element()).color).toBe(
      MUTED,
    );
    expect(getComputedStyle(chip('Model: Sonnet').element()).color).toBe(SOFT);
    // Auto alone wouldn't say what of.
    await expect
      .element(chip('Auto-compact: Auto'))
      .toHaveTextContent('Auto-compact');
  });

  it('leaves the coding agent and auto-compact out once the chat has started', async () => {
    await show(chatWith(), agentsWith(), true);

    expect(chips()).toEqual([
      'Mode: Auto mode',
      'Model: Auto model',
      'Effort: Auto effort',
    ]);
  });

  it('shows what an Antigravity chat’s agent offers', async () => {
    await show(chatWith({agent: 'antigravity'}));

    await chip('Model: Auto model').click();

    expect(choices('Model')).toEqual([
      'DefaultAuto',
      'Gemini 4 Neon',
      'Gemini 4 Carbon',
      'Gemini 4 Hydrogen',
      'Gemini Pro Orchestrator (Neon)',
      'Gemini Pro Orchestrator',
      'Gemini Pro Orchestrator (Argon)',
      'Claude Opus 5.5',
      'Claude Sonnet 5.5',
    ]);
  });

  it('lists the coding agents, one that can’t run faint with why, and what picking means', async () => {
    const {onChange} = await show(
      chatWith(),
      agentsWith({}, agents => {
        Object.assign(agents[1]!, {
          status: 'login',
          options: null,
          readAt: null,
        });
      }),
    );

    await chip('Coding agent: Claude Code').click();

    await expect
      .element(menu('Coding agent'))
      .toHaveTextContent(
        'Coding agentClaude CodeAntigravitynot signed inLog in in SettingsSet when the chat starts. After the first message, start a new chat to use another agent.',
      );
    await expect
      .element(
        menu('Coding agent').getByRole('menuitemradio', {name: /^Antigravity/}),
      )
      .toHaveAttribute('aria-disabled', 'true');
    await menu('Coding agent')
      .getByRole('menuitemradio', {name: /^Antigravity/})
      .click({force: true});
    expect(onChange).not.toHaveBeenCalled();
  });

  it('shows each coding agent’s own logo beside its name in the menu', async () => {
    await show(chatWith());

    await chip('Coding agent: Claude Code').click();

    await expect.element(menu('Coding agent')).toBeVisible();
    expect(
      menu('Coding agent')
        .getByRole('menuitemradio')
        .elements()
        .map(e => [e.textContent, e.querySelector('img')?.dataset['agent']]),
    ).toEqual([
      ['Claude Code', 'claude-code'],
      ['Antigravity', 'antigravity'],
    ]);
  });

  it('picks when the chat auto-compacts: Default from Settings, Auto, the token counts, then Off', async () => {
    const {onChange} = await show(
      chatWith(),
      agentsWith({autoCompact: 400_000}),
    );

    expect(getComputedStyle(chip('Auto-compact: 400K').element()).color).toBe(
      MUTED,
    );
    await chip('Auto-compact: 400K').click();

    expect(choices('Auto-compact')).toEqual([
      'Default400K, from Settings',
      'AutoRecommended',
      '1M',
      '500K',
      '400K',
      '300K',
      '200K',
      '100K',
      'Off',
    ]);
    await expect
      .element(menu('Auto-compact'))
      .toMatchTextContent(
        /Set when the chat starts\. Auto compacts where Claude Code is tuned to for its model\.$/,
      );
    await menu('Auto-compact')
      .getByRole('menuitemradio', {name: '300K'})
      .click();
    expect(onChange.mock.calls).toEqual([[{autoCompact: 300_000}]]);
  });

  it('shows a chat’s own auto-compact, a count it doesn’t offer among the rest', async () => {
    await show(chatWith({autoCompact: 250_000}));

    expect(getComputedStyle(chip('Auto-compact: 250K').element()).color).toBe(
      SOFT,
    );
    await chip('Auto-compact: 250K').click();

    expect(choices('Auto-compact').slice(5, 8)).toEqual([
      '300K',
      '250K',
      '200K',
    ]);
    await expect
      .element(menu('Auto-compact').getByRole('menuitemradio', {name: '250K'}))
      .toHaveAttribute('aria-checked', 'true');
  });

  it('sends an agent that isn’t signed in to Settings to log in', async () => {
    const {onChange, onLogIn} = await show(
      chatWith(),
      agentsWith({}, agents => {
        Object.assign(agents[1]!, {
          status: 'login',
          options: null,
          readAt: null,
        });
      }),
    );

    await chip('Coding agent: Claude Code').click();
    await menu('Coding agent')
      .getByRole('menuitem', {name: 'Log in in Settings'})
      .click();

    expect(onLogIn).toHaveBeenCalledTimes(1);
    expect(onChange).not.toHaveBeenCalled();
    await expect.element(menu('Coding agent')).not.toBeInTheDocument();
  });

  it('offers no login for an agent that isn’t installed', async () => {
    await show(
      chatWith(),
      agentsWith({}, agents => {
        Object.assign(agents[1]!, {
          status: 'missing',
          options: null,
          readAt: null,
        });
      }),
    );

    await chip('Coding agent: Claude Code').click();

    await expect
      .element(menu('Coding agent'))
      .toMatchTextContent(/Antigravitynot installedSet when/);
    await expect
      .element(menu('Coding agent').getByRole('menuitem'))
      .not.toBeInTheDocument();
  });

  it('puts the chat on another coding agent, back on Settings’ options', async () => {
    const {onChange} = await show(
      chatWith({model: 'opus', autoCompact: 'off'}),
    );

    await chip('Coding agent: Claude Code').click();
    await menu('Coding agent')
      .getByRole('menuitemradio', {name: /^Antigravity/})
      .click();

    expect(onChange.mock.calls).toEqual([
      [
        {
          agent: 'antigravity',
          mode: null,
          model: null,
          effort: null,
          autoCompact: null,
        },
      ],
    ]);
    await expect.element(menu('Coding agent')).not.toBeInTheDocument();
  });

  it('has no Auto-compact for Antigravity, which compacts itself', async () => {
    await show(chatWith({agent: 'antigravity'}));

    expect(chips()).toEqual([
      'Coding agent: Antigravity',
      'Mode: Auto mode',
      'Model: Auto model',
      'Effort: Auto effort',
    ]);
  });

  it('offers Default from Settings, then the agent’s own values, and picks one for the next message', async () => {
    const {onChange} = await show(chatWith(), agentsWith({model: 'opus'}));

    await chip('Model: Opus').click();

    await expect
      .element(menu('Model'))
      .toMatchTextContent(
        /^Model · read from Claude CodeDefaultOpus, from SettingsAutoOpus.*Haiku 5Applies from your next message\.$/,
      );
    expect(choices('Model')[0]).toBe('DefaultOpus, from Settings');
    await expect
      .element(
        menu('Model')
          .getByRole('menuitemradio', {name: /^Default/})
          .first(),
      )
      .toHaveAttribute('aria-checked', 'true');
    await menu('Model')
      .getByRole('menuitemradio', {name: 'Sonnet', exact: true})
      .click();

    expect(onChange.mock.calls).toEqual([[{model: 'sonnet'}]]);
  });

  it('goes back to Default, following Settings again', async () => {
    const {onChange} = await show(chatWith({effort: 'high'}));

    await chip('Effort: High').click();
    await expect
      .element(menu('Effort').getByRole('menuitemradio', {name: 'High'}))
      .toHaveAttribute('aria-checked', 'true');
    await menu('Effort')
      .getByRole('menuitemradio', {name: 'Default Auto'})
      .click();

    expect(onChange.mock.calls).toEqual([[{effort: null}]]);
  });

  it('warns of a model no longer offered, and says what the chat uses instead', async () => {
    await show(
      chatWith({agent: 'antigravity', model: 'gemini-3-5-flash'}),
      agentsWith({}, agents => {
        agents[1]!.defaults.model = 'gemini-4-neon';
      }),
    );

    await chip('Model: gemini-3-5-flash').click();

    await expect
      .element(menu('Model'))
      .toMatchTextContent(
        /gemini-3-5-flashno longer offeredgemini-3-5-flash is no longer offered\. This chat uses Default · Gemini 4 Neon until you pick another\.$/,
      );
  });

  it('glides its highlight to the row pointed at, from the picked one', async () => {
    await show(chatWith({model: 'sonnet'}));
    await chip('Model: Sonnet').click();
    const pill = () => menu('Model').element().querySelector('[data-pill]')!;
    const topOf = (at: Element) => Math.round(at.getBoundingClientRect().top);
    const row = (name: string | RegExp) =>
      menu('Model').getByRole('menuitemradio', {name}).element();
    await expect.poll(() => topOf(pill())).toBe(topOf(row('Sonnet')));

    await menu('Model')
      .getByRole('menuitemradio', {name: /^Default/})
      .hover();

    await expect.poll(() => topOf(pill())).toBe(topOf(row(/^Default/)));
  });
});
