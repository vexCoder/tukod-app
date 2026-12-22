import type {
  CodingAgentChanges,
  CodingAgentDefaults,
  CodingAgentRepository,
  SessionRecord,
} from '@tukod/infra-db';
import {
  AgentLoginRequiredError,
  AgentLogoutUnsupportedError,
  UnknownLoginMethodError,
  type Agent,
} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import type {AgentHost, AgentRun} from '../sessions/agent-host';
import type {TurnEndListener} from '../sessions/session.service';
import {
  CodingAgentService,
  NOT_SIGNED_IN,
  type TurnEnds,
} from './coding-agent.service';
import {UnknownCodingAgentError} from './coding-agent.errors';

const now = new Date(Date.UTC(2026, 11, 2, 10, 0));

/** A fake agent that offers what infra-agent's FakeAgent does. */
const offered = {
  modes: [
    {id: 'default', name: 'Ask'},
    {id: 'auto', name: 'Auto'},
  ],
  models: [
    {id: 'opus', name: 'Opus'},
    {id: 'sonnet', name: 'Sonnet'},
  ],
  efforts: [
    {id: 'low', name: 'Low'},
    {id: 'high', name: 'High'},
  ],
};

const blank = (agent: string): CodingAgentDefaults => ({
  agent,
  mode: null,
  model: null,
  effort: null,
  autoCompact: null,
  signedIn: false,
  updatedAt: new Date(),
});

/**
 * Mocks that answer the way the real ones do: the repository keeps the
 * defaults it is given, `start` gives each coding agent's program (or fails
 * as a missing program does), and the catalog lists Claude Code and
 * Antigravity. Those in `signedIn` were seen logged in from tukod.
 */
function setup(
  programs: Record<string, Agent | Error> = {
    'claude-code': new FakeAgent(),
    antigravity: new FakeAgent(),
  },
  signedIn: string[] = ['claude-code', 'antigravity'],
) {
  const saved = new Map<string, CodingAgentDefaults>(
    signedIn.map(agent => [agent, {...blank(agent), signedIn: true}]),
  );
  const codingAgentRepository = {
    getDefaults: vi
      .fn<CodingAgentRepository['getDefaults']>()
      .mockImplementation(agent => Promise.resolve(saved.get(agent) ?? null)),
    listDefaults: vi
      .fn<CodingAgentRepository['listDefaults']>()
      .mockImplementation(() =>
        Promise.resolve(
          [...saved.values()].sort((a, b) => a.agent.localeCompare(b.agent)),
        ),
      ),
    setDefaults: vi
      .fn<CodingAgentRepository['setDefaults']>()
      .mockImplementation((agent, changes: CodingAgentChanges) => {
        const was = saved.get(agent) ?? blank(agent);
        saved.set(agent, {...was, ...changes, updatedAt: new Date()});
        return Promise.resolve();
      }),
  };
  const run = vi.fn<(agentId: string) => AgentRun>(agentId => {
    const program = programs[agentId];
    return {
      agent:
        program instanceof Error || program === undefined
          ? Promise.reject(program ?? new Error(`No program ${agentId}`))
          : Promise.resolve(program),
      exited: new Promise<never>(() => {}),
      hasExited: false,
    };
  });
  const agentHost = {agentId: 'claude-code', run};
  const service = new CodingAgentService({
    codingAgentRepository:
      codingAgentRepository as unknown as CodingAgentRepository,
    agentHost: agentHost as unknown as AgentHost,
    agentCatalog: {
      list: () => [
        {id: 'claude-code', name: 'Claude Code'},
        {id: 'antigravity', name: 'Antigravity'},
      ],
    },
  });
  return {service, codingAgentRepository, run, saved};
}

beforeEach(() => {
  vi.useFakeTimers({toFake: ['Date']});
  vi.setSystemTime(now);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('listAgents', () => {
  it('lists each coding agent with what it offers and its defaults, none set yet', async () => {
    const {service} = setup();

    expect(await service.listAgents()).toEqual([
      {
        id: 'claude-code',
        name: 'Claude Code',
        status: 'ready',
        problem: null,
        options: offered,
        readAt: now,
        logins: [{id: 'fake-login', name: 'Log in', description: null}],
        canLogOut: true,
        version: {name: 'fake-agent', version: '1.0.0'},
        defaults: {mode: null, model: null, effort: null, autoCompact: null},
      },
      {
        id: 'antigravity',
        name: 'Antigravity',
        status: 'ready',
        problem: null,
        options: offered,
        readAt: now,
        logins: [{id: 'fake-login', name: 'Log in', description: null}],
        canLogOut: true,
        version: {name: 'fake-agent', version: '1.0.0'},
        defaults: {mode: null, model: null, effort: null, autoCompact: null},
      },
    ]);
  });

  it('asks each agent what it offers once, and again only after it could not say', async () => {
    const claude = new FakeAgent();
    const optionsOf = vi.spyOn(claude, 'options');
    const failing = new FakeAgent();
    vi.spyOn(failing, 'options')
      .mockRejectedValueOnce(new AgentLoginRequiredError('Log in first.'))
      .mockResolvedValueOnce(offered);
    const {service} = setup({'claude-code': claude, antigravity: failing});

    await service.listAgents();
    const [, second] = await service.listAgents();
    await service.listAgents();

    expect(optionsOf).toHaveBeenCalledOnce();
    expect(second?.status).toBe('ready');
  });

  it('asks each agent again when asked afresh, as after a login', async () => {
    const claude = new FakeAgent();
    const optionsOf = vi.spyOn(claude, 'options');
    const {service} = setup({'claude-code': claude, antigravity: claude});

    await service.listAgents();
    vi.setSystemTime(new Date(now.getTime() + 60_000));
    const [again] = await service.listAgents({fresh: true});

    expect(optionsOf).toHaveBeenCalledTimes(4);
    expect(again?.readAt).toEqual(new Date(now.getTime() + 60_000));
  });

  it("says when a coding agent isn't installed, or needs its login", async () => {
    const missing = Object.assign(new Error('spawn agy ENOENT'), {
      code: 'ENOENT',
    });
    const needsLogin = new FakeAgent();
    needsLogin.needsLogin = true;
    const {service} = setup({
      'claude-code': needsLogin,
      antigravity: missing,
    });

    expect(
      (await service.listAgents()).map(a => [
        a.id,
        a.status,
        a.problem,
        a.readAt,
        a.logins.map(l => l.id),
        a.version,
      ]),
    ).toEqual([
      [
        'claude-code',
        'login',
        'Authentication required',
        null,
        ['fake-login'],
        {name: 'fake-agent', version: '1.0.0'},
      ],
      ['antigravity', 'missing', 'spawn agy ENOENT', null, [], null],
    ]);
  });
});

describe('signing in', () => {
  it('says an agent that offers a login needs one until a login from tukod works, still saying what it offers', async () => {
    const {service, codingAgentRepository} = setup(undefined, []);

    expect(
      (await service.listAgents()).map(a => [a.id, a.status, a.problem]),
    ).toEqual([
      ['claude-code', 'login', NOT_SIGNED_IN],
      ['antigravity', 'login', NOT_SIGNED_IN],
    ]);
    await service.login('claude-code', 'fake-login');

    expect(codingAgentRepository.setDefaults).toHaveBeenCalledWith(
      'claude-code',
      {signedIn: true},
    );
    expect(
      (await service.listAgents()).map(a => [
        a.id,
        a.status,
        a.problem,
        a.options,
      ]),
    ).toEqual([
      ['claude-code', 'ready', null, offered],
      ['antigravity', 'login', NOT_SIGNED_IN, offered],
    ]);
  });

  it('keeps an agent signed out when its login fails', async () => {
    const {service, codingAgentRepository} = setup(undefined, []);

    await expect(service.login('claude-code', 'nope')).rejects.toStrictEqual(
      new UnknownLoginMethodError('nope'),
    );

    expect(codingAgentRepository.setDefaults).not.toHaveBeenCalled();
    expect((await service.listAgents())[0]?.status).toBe('login');
  });

  it('needs no login for an agent that offers none', async () => {
    const plain = new FakeAgent();
    Object.defineProperty(plain, 'logins', {value: []});
    const {service} = setup({'claude-code': plain, antigravity: plain}, []);

    expect((await service.listAgents()).map(a => a.status)).toEqual([
      'ready',
      'ready',
    ]);
  });

  it('signs an agent out when it refuses a turn for want of a login, and not for another failure', async () => {
    const {service, codingAgentRepository} = setup();
    let heard: TurnEndListener | null = null;
    const stop = vi.fn<() => void>();
    const onTurnEnd = vi.fn<TurnEnds['onTurnEnd']>(listener => {
      heard = listener;
      return stop;
    });
    const session = {agent: 'antigravity'} as SessionRecord;
    const cause = {event: null, byPerson: true};

    const stopWatching = service.watchLogins({onTurnEnd});
    heard!(session, null, {
      stopReason: null,
      failure: {reason: 'error', message: 'Boom.'},
      cause,
    });
    heard!(session, null, {stopReason: 'end_turn', failure: null, cause});
    heard!(session, null, {
      stopReason: null,
      failure: {reason: 'login_required', message: 'Authentication required'},
      cause,
    });
    stopWatching();

    expect(codingAgentRepository.setDefaults.mock.calls).toEqual([
      ['antigravity', {signedIn: false}],
    ]);
    await vi.waitFor(async () =>
      expect((await service.listAgents())[1]?.status).toBe('login'),
    );
    expect(stop).toHaveBeenCalledOnce();
  });
});

describe('login', () => {
  it('logs in to a coding agent its way, then asks again what it offers', async () => {
    const claude = new FakeAgent();
    claude.needsLogin = true;
    const {service} = setup({
      'claude-code': claude,
      antigravity: new FakeAgent(),
    });
    expect((await service.listAgents())[0]?.status).toBe('login');

    await service.login('claude-code', 'fake-login');

    expect(claude.loggedInWith).toEqual(['fake-login']);
    const [after] = await service.listAgents();
    expect(after).toMatchObject({status: 'ready', options: offered});
  });

  it('asks again what it offers after logging in again, as to another account', async () => {
    const claude = new FakeAgent();
    const optionsOf = vi.spyOn(claude, 'options');
    const {service} = setup({
      'claude-code': claude,
      antigravity: new FakeAgent(),
    });
    await service.listAgents();

    await service.login('claude-code', 'fake-login');
    await service.listAgents();

    expect(optionsOf).toHaveBeenCalledTimes(2);
  });

  it("refuses a coding agent tukod doesn't know, and passes on a login the agent doesn't offer", async () => {
    const {service, run} = setup();

    await expect(service.login('codex', 'fake-login')).rejects.toStrictEqual(
      new UnknownCodingAgentError('codex'),
    );
    await expect(service.login('claude-code', 'api-key')).rejects.toStrictEqual(
      new UnknownLoginMethodError('api-key'),
    );
    expect(run).not.toHaveBeenCalledWith('codex');
  });
});

describe('logout', () => {
  it('logs out of the coding agent only, which then needs its login', async () => {
    const claude = new FakeAgent();
    const antigravity = new FakeAgent();
    const {service, codingAgentRepository} = setup({
      'claude-code': claude,
      antigravity,
    });
    await service.listAgents();

    await service.logout('claude-code');

    expect([claude.loggedOut, antigravity.loggedOut]).toEqual([1, 0]);
    expect(codingAgentRepository.setDefaults.mock.calls).toEqual([
      ['claude-code', {signedIn: false}],
    ]);
    expect(
      (await service.listAgents()).map(a => [a.id, a.status, a.options]),
    ).toEqual([
      // Asked again what it offers, which it can't say logged out.
      ['claude-code', 'login', null],
      ['antigravity', 'ready', offered],
    ]);
  });

  it('keeps an agent signed in when logging out fails', async () => {
    const claude = new FakeAgent();
    vi.spyOn(claude, 'logout').mockRejectedValue(new Error('Disk full'));
    const {service} = setup({
      'claude-code': claude,
      antigravity: new FakeAgent(),
    });

    await expect(service.logout('claude-code')).rejects.toThrow('Disk full');

    expect((await service.listAgents())[0]?.status).toBe('ready');
  });

  it("says which agents can be logged out of, and refuses one that can't, or tukod doesn't know", async () => {
    const claude = new FakeAgent();
    claude.canLogOut = false;
    const {service, run} = setup({
      'claude-code': claude,
      antigravity: new FakeAgent(),
    });

    expect((await service.listAgents()).map(a => a.canLogOut)).toEqual([
      false,
      true,
    ]);
    await expect(service.logout('claude-code')).rejects.toStrictEqual(
      new AgentLogoutUnsupportedError(),
    );
    await expect(service.logout('codex')).rejects.toStrictEqual(
      new UnknownCodingAgentError('codex'),
    );
    expect(run).not.toHaveBeenCalledWith('codex');
  });
});

describe('defaults', () => {
  it("sets a coding agent's defaults, only what is given, and refuses one tukod doesn't know", async () => {
    const {service, codingAgentRepository} = setup();

    await service.setDefaults('claude-code', {mode: 'auto', model: 'opus'});
    await service.setDefaults('claude-code', {effort: 'high'});
    await expect(
      service.setDefaults('codex', {mode: 'auto'}),
    ).rejects.toStrictEqual(new UnknownCodingAgentError('codex'));

    expect(codingAgentRepository.setDefaults.mock.calls).toEqual([
      ['claude-code', {mode: 'auto', model: 'opus'}],
      ['claude-code', {effort: 'high'}],
    ]);
    expect(await service.getDefaults('claude-code')).toEqual({
      mode: 'auto',
      model: 'opus',
      effort: 'high',
      autoCompact: null,
    });
  });
});

describe('settingsFor', () => {
  it("takes a session's own settings first, then its coding agent's defaults, leaving out what neither sets", async () => {
    const {service} = setup();
    await service.setDefaults('claude-code', {
      mode: 'auto',
      model: 'opus',
      autoCompact: 'off',
    });

    expect(
      await service.settingsFor('claude-code', {
        mode: 'plan',
        model: null,
        effort: null,
        autoCompact: null,
      }),
    ).toEqual({mode: 'plan', model: 'opus', autoCompact: 'off'});
    expect(
      await service.settingsFor('antigravity', {
        mode: null,
        model: null,
        effort: 'high',
        autoCompact: null,
      }),
    ).toEqual({effort: 'high'});
  });
});
