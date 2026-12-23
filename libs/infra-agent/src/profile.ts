import type {ToolCallUpdate} from '@agentclientprotocol/sdk/unstable';
import {startProcess} from './connect';
import type {Agent, AgentChannel, AgentCommand, SessionOptions} from './types';

/**
 * Everything that differs between coding agents. Each agent gets one subclass
 * that overrides only what is different; the rest of infra-agent stays generic.
 */
export abstract class AgentProfile {
  /** The id settings use, like `claude-code`. */
  abstract readonly id: string;
  abstract readonly name: string;
  /** How to run the agent program. */
  abstract command(): AgentCommand;

  /**
   * The logins it offers that tukod offers too, by id, in the order to show
   * them. `null`, the default, offers every one.
   */
  readonly loginMethods: readonly string[] | null = null;

  /**
   * Reads the command line out of an `execute` tool call. ACP has no standard
   * field for it, so the default is the call's title.
   */
  commandOf(call: {title: string; input: unknown}): string | null {
    return call.title || null;
  }

  /**
   * The name the agent gives a tool from an MCP server, which is what its
   * tool calls and permission requests carry. Most agents, Claude Code among
   * them, use `mcp__<server>__<tool>`.
   */
  toolNameOf(server: string, tool: string): string {
    return `mcp__${server}__${tool}`;
  }

  /**
   * The tool's own name, like `Bash`, where an update of its call says it.
   * ACP has a field for it.
   */
  toolOf(update: ToolCallUpdate): string | null {
    return update.name ?? null;
  }

  /**
   * What the agent says a call does, in its own words. ACP has no field for
   * it, so by default none does.
   */
  descriptionOf(call: {tool: string | null; input: unknown}): string | null {
    void call;
    return null;
  }

  /**
   * The text a call produced, out of whatever the agent wraps it in.
   * `ended` when this is the call's result. By default, it is as it came.
   */
  outputOf({
    text,
  }: {
    tool: string | null;
    text: string;
    ended: boolean;
  }): string {
    return text;
  }

  /**
   * What a session opens with beyond ACP's own fields: its `_meta`, which
   * ACP leaves to each agent, and tukod's instructions where the agent takes
   * them. By default, the instructions go in ACP's `systemPrompt`, to a new
   * session only: one picked up again keeps the ones it started with.
   */
  sessionParams(
    options: SessionOptions,
    how: 'new' | 'resume',
  ): Record<string, unknown> {
    const {systemPrompt} = options;
    if (how !== 'new' || !systemPrompt) return {};
    return {
      systemPrompt: {
        mode: systemPrompt.mode,
        content: [{type: 'text', text: systemPrompt.text}],
      },
    };
  }

  /**
   * Reads what fills a session's context window, the agent's own way, as
   * ACP has no request for it, and maps it into tukod's report. The session
   * checks it against ContextReport, as every agent's. `null`, the default,
   * for an agent that can't say.
   */
  readContext(channel: AgentChannel): Promise<unknown> {
    void channel;
    return Promise.resolve(null);
  }

  /** Starts the agent. The default runs `command()` and talks over its stdin and stdout. */
  start(): Promise<Agent> {
    return startProcess(this.command(), this);
  }
}
