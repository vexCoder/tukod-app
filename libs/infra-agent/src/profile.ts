import {startProcess} from './connect';
import type {Agent, AgentChannel, AgentChoice, AgentCommand} from './types';

/**
 * Everything that differs between coding agents. Each agent gets one subclass
 * that overrides only what is different; the rest of infra-agent stays generic.
 */
export abstract class AgentProfile {
  /** The id settings use, like `claude-code`. */
  abstract readonly id: string;
  abstract readonly name: string;
  /** The modes a session can run in, the agent's own default first. */
  readonly modes: AgentChoice[] = [];
  /** The models it can use. */
  readonly models: AgentChoice[] = [];
  /** How hard it can think. */
  readonly efforts: AgentChoice[] = [];
  /** How to run the agent program. */
  abstract command(): AgentCommand;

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

  /** What a session opens with in its `_meta`, which ACP leaves to each agent. */
  sessionMeta(): Record<string, unknown> | undefined {
    return undefined;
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
