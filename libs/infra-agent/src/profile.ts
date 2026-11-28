import {startProcess} from './connect';
import type {Agent, AgentCommand} from './types';

/**
 * Everything that differs between coding agents. Each agent gets one subclass
 * that overrides only what is different; the rest of infra-agent stays generic.
 */
export abstract class AgentProfile {
  /** The id settings use, like `claude-code`. */
  abstract readonly id: string;
  abstract readonly name: string;
  /** The mode in which the agent asks before every change, or `null` if it has none. */
  readonly askFirstMode: string | null = null;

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

  /** Starts the agent. The default runs `command()` and talks over its stdin and stdout. */
  start(): Promise<Agent> {
    return startProcess(this.command(), this);
  }
}
