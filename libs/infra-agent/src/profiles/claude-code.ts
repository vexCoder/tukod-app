import type {ToolCallUpdate} from '@agentclientprotocol/sdk/unstable';
import {createRequire} from 'node:module';
import {dirname, join} from 'node:path';
import {z} from 'zod';
import {InvalidContextReportError} from '../context-report';
import {AgentProfile} from '../profile';
import type {AgentChannel, AgentCommand, SessionOptions} from '../types';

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

/** Claude Code's tools that run a command. */
const TERMINALS = new Set(['Bash', 'PowerShell']);

/** The tool's name, which the adapter gives in its `_meta` with every update. */
const ToolMeta = z.object({claudeCode: z.object({toolName: z.string()})});

/** A command's input, with what it does in Claude's own words. */
const Described = z.object({command: z.string(), description: z.string()});

/** What a command's output comes in: one fence around all of it. */
const FENCED = /^(`{3,})(?:console)?\r?\n([\s\S]*?)\r?\n?\1\s*$/;

/** Claude Code, through its ACP adapter. It uses the login of the `claude` CLI. */
export class ClaudeCode extends AgentProfile {
  readonly id = 'claude-code';
  readonly name = 'Claude Code';
  /**
   * The Claude subscription's login in the browser (`claude-login` where
   * the adapter thinks there's no browser), then the Console's.
   */
  override readonly loginMethods = [
    'claude-ai-login',
    'claude-login',
    'console-login',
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
   * them `/context`'s report, which it sends nothing else that way; and gives
   * Claude Code its auto-compact and the files it isn't to read, as its own
   * settings. Those hold in every mode.
   */
  override sessionParams(
    options: SessionOptions,
    how: 'new' | 'resume',
  ): Record<string, unknown> {
    const {autoCompact, offLimits = []} = options;
    // Claude Code's own settings for the session, as its --settings: its
    // window is "auto" or a number of tokens.
    const settings = {
      ...(autoCompact === 'off' && {autoCompactEnabled: false}),
      ...(autoCompact !== undefined &&
        autoCompact !== 'off' && {
          autoCompactEnabled: true,
          autoCompactWindow: autoCompact,
        }),
      ...(offLimits.length > 0 && {
        permissions: {deny: offLimits.map(path => `Read(${ruleOf(path)})`)},
      }),
    };
    return {
      ...super.sessionParams(options, how),
      _meta: {
        claudeCode: {
          emitRawSDKMessages: [{type: 'assistant'}],
          ...(Object.keys(settings).length > 0 && {options: {settings}}),
        },
      },
    };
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

  /** An update of a call has its tool only in the adapter's `_meta`. */
  override toolOf(update: ToolCallUpdate): string | null {
    const meta = ToolMeta.safeParse(update._meta);
    return (
      super.toolOf(update) ??
      (meta.success ? meta.data.claudeCode.toolName : null)
    );
  }

  /** Its terminal tools say what a command does in `input.description`. */
  override descriptionOf({
    tool,
    input,
  }: {
    tool: string | null;
    input: unknown;
  }): string | null {
    // It has nothing to say for itself: it loads other tools' definitions.
    if (tool === 'ToolSearch') return 'Loaded its tools';
    const said = Described.safeParse(input);
    return said.success ? said.data.description : null;
  }

  /**
   * A command's output comes in a fence. Until it has any, the adapter shows
   * the command's description in its place, with no fence.
   */
  override outputOf({
    tool,
    text,
    ended,
  }: {
    tool: string | null;
    text: string;
    ended: boolean;
  }): string {
    if (tool === null || !TERMINALS.has(tool)) return text;
    const fenced = FENCED.exec(text);
    if (fenced) return fenced[2] ?? '';
    return ended ? text : '';
  }
}

/**
 * A full path as Claude Code's rules take one: after two slashes, with
 * forward ones, and a Windows drive as its letter, like `//c/work/.env`.
 */
function ruleOf(path: string): string {
  const slashed = path.replaceAll('\\', '/');
  const drive = /^([A-Za-z]):(.*)$/.exec(slashed);
  return drive ? `//${drive[1]!.toLowerCase()}${drive[2]}` : `/${slashed}`;
}
