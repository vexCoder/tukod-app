import type {Agent} from '@tukod/infra-agent';
import {FakeAgent} from '@tukod/infra-agent/testing';
import {describe, expect, it, vi} from 'vite-plus/test';
import {AgentHost} from './agent-host';
import {AgentExitedError} from './session.errors';

/** A host whose starter hands out `agents` in turn, as new programs. */
function setup(...agents: Array<FakeAgent | Error>) {
  const start = vi.fn<() => Promise<Agent>>();
  for (const next of agents) {
    if (next instanceof Error) start.mockRejectedValueOnce(next);
    else start.mockResolvedValueOnce(next);
  }
  const host = new AgentHost({agentStarter: {agentId: 'fake', start}});
  return {host, start};
}

const closable = () => ({close: vi.fn<() => void>()});

describe('run', () => {
  it('starts the program the first time, and gives the same run while it runs', async () => {
    const agent = new FakeAgent();
    const {host, start} = setup(agent);

    const first = host.run();
    const again = host.run();

    expect(again).toBe(first);
    expect(await first.agent).toBe(agent);
    expect(first.hasExited).toBe(false);
    expect(start).toHaveBeenCalledOnce();
  });

  it('ends the run when the program exits, and starts a new one next time', async () => {
    const first = new FakeAgent();
    const second = new FakeAgent();
    const {host, start} = setup(first, second);
    const run = host.run();
    await run.agent;

    first.exit(3);

    expect(run.hasExited).toBe(true);
    await expect(run.exited).rejects.toStrictEqual(new AgentExitedError(3));
    const next = host.run();
    expect(next).not.toBe(run);
    expect(await next.agent).toBe(second);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('starts again next time when the program could not start', async () => {
    const agent = new FakeAgent();
    const {host, start} = setup(new Error('spawn claude ENOENT'), agent);
    const failed = host.run();

    await expect(failed.agent).rejects.toThrow('spawn claude ENOENT');

    expect(await host.run().agent).toBe(agent);
    expect(start).toHaveBeenCalledTimes(2);
  });

  it('gives the agent id sessions are made with', () => {
    expect(setup().host.agentId).toBe('fake');
  });
});

describe('runs of each coding agent', () => {
  it("starts each coding agent's own program, once while it runs, the default one when none is named", async () => {
    const claude = new FakeAgent();
    const gemini = new FakeAgent();
    const start = vi
      .fn<(agentId: string) => Promise<Agent>>()
      .mockImplementation(id =>
        Promise.resolve(id === 'antigravity' ? gemini : claude),
      );
    const host = new AgentHost({agentStarter: {agentId: 'claude-code', start}});

    const own = host.run('antigravity');
    expect(host.run('antigravity')).toBe(own);
    expect(await own.agent).toBe(gemini);
    expect(await host.run().agent).toBe(claude);
    expect(await host.run('claude-code').agent).toBe(claude);
    expect(start.mock.calls).toEqual([['antigravity'], ['claude-code']]);

    await host.close();
    expect([claude.closed, gemini.closed]).toEqual([true, true]);
  });

  it('starts again only the coding agent whose program exited', async () => {
    const claude = new FakeAgent();
    const gemini = new FakeAgent();
    const again = new FakeAgent();
    const start = vi
      .fn<(agentId: string) => Promise<Agent>>()
      .mockResolvedValueOnce(claude)
      .mockResolvedValueOnce(gemini)
      .mockResolvedValueOnce(again);
    const host = new AgentHost({agentStarter: {agentId: 'claude-code', start}});
    const first = host.run('claude-code');
    await first.agent;
    await host.run('antigravity').agent;

    gemini.exit(1);

    expect(host.run('claude-code')).toBe(first);
    expect(await host.run('antigravity').agent).toBe(again);
    expect(start.mock.calls.map(([id]) => id)).toEqual([
      'claude-code',
      'antigravity',
      'antigravity',
    ]);
  });
});

describe('live sessions', () => {
  it('makes one per session with create, the first time it is asked for', () => {
    const {host} = setup();
    const one = closable();
    const create = vi.fn<() => typeof one>(() => one);

    expect(host.findLiveSession('s1')).toBeUndefined();
    expect(host.liveSession('s1', create)).toBe(one);
    expect(host.liveSession('s1', create)).toBe(one);
    expect(host.findLiveSession('s1')).toBe(one);
    expect(create).toHaveBeenCalledOnce();
  });

  it('lists them all', () => {
    const {host} = setup();
    const one = closable();
    const two = closable();
    host.liveSession('s1', () => one);
    host.liveSession('s2', () => two);

    expect(host.liveSessions()).toEqual([one, two]);
  });

  it('closes and forgets one, leaving the others, and a new one is made after', () => {
    const {host} = setup();
    const one = closable();
    const two = closable();
    host.liveSession('s1', () => one);
    host.liveSession('s2', () => two);

    host.forget('s1');
    host.forget('nope');

    expect(one.close).toHaveBeenCalledOnce();
    expect(two.close).not.toHaveBeenCalled();
    expect(host.findLiveSession('s1')).toBeUndefined();
    expect(host.liveSessions()).toEqual([two]);
  });
});

describe('close', () => {
  it('closes every live session, then the program', async () => {
    const agent = new FakeAgent();
    const {host} = setup(agent);
    const one = closable();
    host.liveSession('s1', () => one);
    await host.run().agent;

    await host.close();

    expect(one.close).toHaveBeenCalledOnce();
    expect(agent.closed).toBe(true);
  });

  it('has nothing to close when the program never started, or could not', async () => {
    const {host} = setup(new Error('spawn claude ENOENT'));
    await host.close();

    const failed = host.run();
    await failed.agent.catch(() => {});
    await expect(host.close()).resolves.toBeUndefined();
  });
});
