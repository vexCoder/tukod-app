import {existsSync} from 'node:fs';
import {join} from 'node:path';
import {AgentProfile} from '../profile';
import type {AgentChannel, AgentCommand, SessionOptions} from '../types';

/**
 * Google Antigravity, through its CLI's own ACP server, `agy acp`. It uses
 * the login of the `agy` CLI. Its models are Gemini's, like Gemini 4 Neon.
 */
export class Antigravity extends AgentProfile {
  readonly id = 'antigravity';
  readonly name = 'Antigravity';
  /** Its Google login in the browser; not the code pasted in a terminal. */
  override readonly loginMethods = ['oauth-personal'];

  constructor(
    private readonly options: {
      env?: NodeJS.ProcessEnv;
      /** Whether a file is there; the real disk's unless a test says. */
      exists?: (path: string) => boolean;
    } = {},
  ) {
    super();
  }

  /** Its installer puts `agy` in the user's own programs, maybe not on the PATH yet. */
  command(): AgentCommand {
    const env = this.options.env ?? process.env;
    const exists = this.options.exists ?? existsSync;
    const local = env.LOCALAPPDATA;
    const installed =
      local === undefined ? null : join(local, 'agy', 'bin', 'agy.exe');
    return {
      command: installed !== null && exists(installed) ? installed : 'agy',
      args: ['acp'],
      env,
    };
  }

  /** It takes tukod's instructions under its own _meta, added to its own. */
  override sessionParams(
    options: SessionOptions,
    how: 'new' | 'resume',
  ): Record<string, unknown> {
    const {systemPrompt} = options;
    if (how !== 'new' || !systemPrompt) return {};
    return {_meta: {antigravity: {systemPrompt: {append: systemPrompt.text}}}};
  }

  /**
   * It has no /context over ACP, but tells how full the context is after
   * each turn: that, as used and free.
   */
  override readContext(channel: AgentChannel): Promise<unknown> {
    const usage = channel.lastUsage();
    if (usage === null) return Promise.resolve(null);
    return Promise.resolve({
      model: null,
      used: usage.used,
      size: usage.size,
      rows: [
        {name: 'Used', tokens: usage.used, kind: 'used'},
        {
          name: 'Free space',
          tokens: Math.max(usage.size - usage.used, 0),
          kind: 'free',
        },
      ],
      details: [],
    });
  }
}
