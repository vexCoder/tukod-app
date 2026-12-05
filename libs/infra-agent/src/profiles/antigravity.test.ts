import {join} from 'node:path';
import {describe, expect, it} from 'vite-plus/test';
import type {AgentChannel, Usage} from '../types';
import {Antigravity} from './antigravity';

const installed = join(
  'C:\\Users\\me\\AppData\\Local',
  'agy',
  'bin',
  'agy.exe',
);

/** A channel whose session last reported `usage`, and that takes nothing else. */
function channelWith(usage: Usage | null): AgentChannel {
  return {
    sessionId: 'acp-1',
    quietPrompt: () =>
      Promise.reject(new Error('Antigravity has no /context.')),
    listen: () => () => {},
    request: () => Promise.reject(new Error('No such request.')),
    lastUsage: () => usage,
  };
}

describe('Antigravity', () => {
  it('runs `agy acp`, from where its installer puts it, or from the PATH', () => {
    const env = {LOCALAPPDATA: 'C:\\Users\\me\\AppData\\Local'};

    expect(
      new Antigravity({env, exists: path => path === installed}).command(),
    ).toEqual({command: installed, args: ['acp'], env});
    expect(new Antigravity({env, exists: () => false}).command()).toEqual({
      command: 'agy',
      args: ['acp'],
      env,
    });
  });

  it("gives tukod's instructions where it takes them, under its own _meta, and only to a new session", () => {
    const agy = new Antigravity();

    expect(
      agy.sessionParams(
        {cwd: '/work', systemPrompt: {mode: 'append', text: 'Be brief.'}},
        'new',
      ),
    ).toEqual({_meta: {antigravity: {systemPrompt: {append: 'Be brief.'}}}});
    expect(agy.sessionParams({cwd: '/work'}, 'new')).toEqual({});
    expect(
      agy.sessionParams(
        {cwd: '/work', systemPrompt: {mode: 'append', text: 'Be brief.'}},
        'resume',
      ),
    ).toEqual({});
  });

  it('reads what fills the context from what the session last reported, and nothing before it has', async () => {
    const agy = new Antigravity();

    expect(
      await agy.readContext(
        channelWith({used: 13_122, size: 1_048_576, cost: null}),
      ),
    ).toEqual({
      model: null,
      used: 13_122,
      size: 1_048_576,
      rows: [
        {name: 'Used', tokens: 13_122, kind: 'used'},
        {name: 'Free space', tokens: 1_035_454, kind: 'free'},
      ],
      details: [],
    });
    expect(await agy.readContext(channelWith(null))).toBeNull();
  });
});
