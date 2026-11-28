import {
  fromMcpServer,
  type McpServerAdapter,
} from '@agentclientprotocol/sdk/experimental/mcp-server';
import {McpServer} from '@modelcontextprotocol/server';
import type {z} from 'zod';
import type {AgentTool} from './types';

/** The MCP server name the agent sees tukod's tools under. */
export const TOOL_SERVER = 'tukod';

/** An AgentTool, with `run` typed by its input schema. */
export function defineTool<Input extends z.ZodObject>(tool: {
  name: string;
  description: string;
  input: Input;
  run(input: z.output<Input>): Promise<unknown>;
}): AgentTool {
  return tool as unknown as AgentTool;
}

/** What the agent gets back for a tool's result. */
export function resultText(result: unknown): string {
  if (typeof result === 'string') return result;
  return result === undefined ? 'Done.' : JSON.stringify(result);
}

/**
 * Serves `tools` as one MCP server. The MCP SDK wants a fresh server for each
 * request, so the factory builds one every time.
 */
export function toolServer(tools: AgentTool[]): McpServerAdapter {
  return fromMcpServer(() => {
    const server = new McpServer({name: TOOL_SERVER, version: '0.0.0'});
    for (const tool of tools) {
      server.registerTool(
        tool.name,
        {description: tool.description, inputSchema: tool.input},
        async input => {
          try {
            const result = await tool.run(input as Record<string, unknown>);
            return {content: [{type: 'text', text: resultText(result)}]};
          } catch (error) {
            const text = error instanceof Error ? error.message : String(error);
            return {content: [{type: 'text', text}], isError: true};
          }
        },
      );
    }
    return server;
  });
}
