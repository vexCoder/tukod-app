import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {AgentProfile} from '../profile';
import type {AgentCommand} from '../types';

/** Claude Code, through its ACP adapter. It uses the login of the `claude` CLI. */
export class ClaudeCode extends AgentProfile {
  readonly id = 'claude-code';
  readonly name = 'Claude Code';
  /** Claude Code's Manual mode: every edit and command goes to `onPermission` first. */
  override readonly askFirstMode = 'default';

  constructor(private readonly options: {env?: NodeJS.ProcessEnv} = {}) {
    super();
  }

  command(): AgentCommand {
    const require = createRequire(import.meta.url);
    const adapterDir = dirname(
      require.resolve('@agentclientprotocol/claude-agent-acp/package.json'),
    );

    // Started from inside a Claude Code session, this process carries that
    // session's settings (CLAUDE_CODE_*, ANTHROPIC_BASE_URL). The adapter would
    // try that session's login and fail, so they are left out.
    const env = Object.fromEntries(
      Object.entries(this.options.env ?? process.env).filter(
        ([name]) => !/^CLAUDE/i.test(name) && name !== 'ANTHROPIC_BASE_URL',
      ),
    );
    // Inside Electron, process.execPath is Electron itself; this makes it act as Node.
    if (process.versions['electron']) env['ELECTRON_RUN_AS_NODE'] = '1';

    return {
      command: process.execPath,
      args: [join(adapterDir, 'dist', 'index.js')],
      env,
    };
  }

  /** Claude's terminal tools keep the command line in `input.command`. */
  override commandOf(call: {title: string; input: unknown}): string | null {
    const {input} = call;
    if (typeof input === 'object' && input !== null && 'command' in input) {
      const {command} = input;
      if (typeof command === 'string') return command;
    }
    return super.commandOf(call);
  }
}
