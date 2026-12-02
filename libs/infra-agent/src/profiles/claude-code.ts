import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {z} from 'zod';
import {InvalidContextReportError} from '../context-report';
import {AgentProfile} from '../profile';
import type {AgentChannel, AgentCommand} from '../types';

const tokens = z.number();

/**
 * Claude Code's raw `/context` data, `context_usage`, in its own names: its
 * input, checked before it is mapped. The report it becomes is checked
 * again, against tukod's ContextReport, like every agent's.
 */
const ClaudeContextUsage = z.object({
  model: z.string(),
  total_tokens: tokens,
  raw_max_tokens: tokens,
  categories: z.array(z.object({name: z.string(), tokens, kind: z.string()})),
  mcp_tools: z
    .array(z.object({name: z.string(), server_name: z.string(), tokens}))
    .default([]),
  memory_files: z
    .array(z.object({path: z.string(), type: z.string(), tokens}))
    .default([]),
  agents: z
    .array(z.object({agent_type: z.string(), source: z.string(), tokens}))
    .default([]),
  skills: z
    .array(
      z.object({
        name: z.string(),
        source: z.string(),
        plugin_name: z.string().optional(),
        tokens,
      }),
    )
    .default([]),
});

/** One of the adapter's `_claude/sdkMessage` notifications that carries `/context`'s data. */
const ContextMessage = z.object({
  sessionId: z.string(),
  message: z.object({context_usage: z.unknown()}),
});

/**
 * This session's `/context` report, from one of the adapter's
 * `_claude/sdkMessage` notifications, mapped into tukod's report: its
 * categories are the rows, and its four lists the detail groups, leaving out
 * any with nothing in it. `null` for any other message. Throws when the
 * message carries `/context`'s data that isn't in Claude Code's shape.
 */
export function toReport(params: unknown, sessionId: string): unknown {
  const forwarded = ContextMessage.safeParse(params);
  if (!forwarded.success || forwarded.data.message.context_usage === undefined)
    return null;
  if (forwarded.data.sessionId !== sessionId) return null;
  const raw = ClaudeContextUsage.safeParse(
    forwarded.data.message.context_usage,
  );
  if (!raw.success) {
    throw new InvalidContextReportError(
      `Claude Code's context_usage: ${z.prettifyError(raw.error)}`,
    );
  }
  const usage = raw.data;
  const details = [
    {
      name: 'MCP tools',
      items: usage.mcp_tools.map(t => ({
        name: t.name,
        tokens: t.tokens,
        from: t.server_name,
      })),
    },
    {
      name: 'Memory files',
      items: usage.memory_files.map(f => ({
        name: f.path,
        tokens: f.tokens,
        from: f.type,
      })),
    },
    {
      name: 'Custom agents',
      items: usage.agents.map(a => ({
        name: a.agent_type,
        tokens: a.tokens,
        from: a.source,
      })),
    },
    {
      name: 'Skills',
      items: usage.skills.map(k => ({
        name: k.name,
        tokens: k.tokens,
        from: k.plugin_name ?? k.source,
      })),
    },
  ];
  return {
    model: usage.model,
    used: usage.total_tokens,
    size: usage.raw_max_tokens,
    rows: usage.categories,
    details: details.filter(d => d.items.length > 0),
  };
}

/** Claude Code, through its ACP adapter. It uses the login of the `claude` CLI. */
export class ClaudeCode extends AgentProfile {
  readonly id = 'claude-code';
  readonly name = 'Claude Code';
  // The modes its ACP adapter takes; Ask is Claude Code's own default.
  override readonly modes = [
    {id: 'default', name: 'Ask'},
    {id: 'auto', name: 'Auto'},
    {id: 'plan', name: 'Plan'},
    {id: 'acceptEdits', name: 'Accept edits'},
    {id: 'dontAsk', name: "Don't ask"},
    {id: 'bypassPermissions', name: 'Bypass permissions'},
  ];
  // Claude Code takes these names for its newest of each.
  override readonly models = [
    {id: 'opus', name: 'Opus'},
    {id: 'sonnet', name: 'Sonnet'},
    {id: 'haiku', name: 'Haiku'},
  ];
  override readonly efforts = [
    {id: 'low', name: 'Low'},
    {id: 'medium', name: 'Medium'},
    {id: 'high', name: 'High'},
  ];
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

  /**
   * Asks the adapter for Claude Code's assistant messages as they are, among
   * them `/context`'s report. It sends nothing else that way.
   */
  override sessionMeta(): Record<string, unknown> {
    return {claudeCode: {emitRawSDKMessages: [{type: 'assistant'}]}};
  }

  /**
   * Runs Claude Code's own `/context`, quietly, and maps its report from the
   * raw message the adapter forwards as `_claude/sdkMessage`.
   */
  override async readContext(channel: AgentChannel): Promise<unknown> {
    let report: unknown = null;
    // A report not in Claude Code's shape fails the read, once its turn is over.
    let refused: unknown = null;
    const stop = channel.listen('_claude/sdkMessage', params => {
      try {
        const found = toReport(params, channel.sessionId);
        if (found !== null) report = found;
      } catch (error) {
        refused = error;
      }
    });
    try {
      await channel.quietPrompt('/context');
    } finally {
      stop();
    }
    if (refused !== null) throw refused;
    return report;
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
