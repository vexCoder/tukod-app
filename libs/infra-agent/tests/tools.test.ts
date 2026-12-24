import {setFlagsFromString} from 'node:v8';
import {runInNewContext} from 'node:vm';
import {
  agent as fakeAgentApp,
  McpOverAcpCaller,
  type AgentApp,
  type AnyMessage,
  type Stream,
} from '@agentclientprotocol/sdk/unstable';
import {afterEach, describe, expect, it} from 'vite-plus/test';
import {z} from 'zod';
import {connectAgent} from '../src/connect';
import {
  defineTool,
  type Agent,
  type AgentTool,
  type SessionEvent,
} from '../src/index';
import {AgentProfile} from '../src/profile';
import type {AgentCommand} from '../src/types';

class FakeProfile extends AgentProfile {
  readonly id = 'fake';
  readonly name = 'Fake agent';
  command(): AgentCommand {
    throw new Error('The fake agent runs in memory');
  }
}

function streamPair(): {client: Stream; agent: Stream} {
  const toAgent = new TransformStream<AnyMessage, AnyMessage>();
  const toClient = new TransformStream<AnyMessage, AnyMessage>();
  return {
    client: {writable: toAgent.writable, readable: toClient.readable},
    agent: {writable: toClient.writable, readable: toAgent.readable},
  };
}

interface Seen {
  resumed: Array<{sessionId: string; cwd: string}>;
  permissions: string[];
}

/**
 * Saved answers, shaped like Claude Code's in the spike: a prompt names a tool
 * and its arguments as JSON, like `ping {"message":"hello"}`. The agent asks
 * permission for `mcp__tukod__<tool>`, calls it over MCP-over-ACP, and answers
 * with the MCP outcome as its message. `as <session>` claims another session.
 * `listen` has it hear when its tools change from then on, as Claude Code does.
 */
function toolAgent(seen: Seen): AgentApp {
  const caller = new McpOverAcpCaller();
  const serverOf = new Map<string, string>();
  let count = 0;
  const remember = (sessionId: string, servers: unknown[] | undefined) => {
    for (const server of servers ?? []) {
      const s = server as {type?: string; serverId?: string};
      if (s.type === 'acp' && s.serverId) serverOf.set(sessionId, s.serverId);
    }
  };
  return fakeAgentApp({name: 'fake-agent'})
    .onNotification('mcp/message', caller.handleNotification)
    .onRequest('initialize', ({params}) => ({
      protocolVersion: params.protocolVersion,
      agentCapabilities: {mcpCapabilities: {acp: true}},
    }))
    .onRequest('session/new', ({params}) => {
      count += 1;
      const sessionId = `session-${count}`;
      remember(sessionId, params.mcpServers);
      return {sessionId};
    })
    .onRequest('session/resume', ({params}) => {
      seen.resumed.push({sessionId: params.sessionId, cwd: params.cwd});
      remember(params.sessionId, params.mcpServers);
      return {};
    })
    .onRequest('session/prompt', async ({params, client}) => {
      const {sessionId} = params;
      const text =
        params.prompt[0]?.type === 'text' ? params.prompt[0].text : '';
      if (text === 'listen') {
        await new Promise<void>(listening => {
          caller
            .request(
              client,
              serverOf.get(sessionId) ?? 'none',
              'subscriptions/listen',
              {notifications: {toolsListChanged: true}},
              {onNotification: () => listening()},
            )
            .catch(() => {});
        });
        return {stopReason: 'end_turn'};
      }
      const [, tool = '', args = '{}', claimed] =
        /^(\S+) (\{.*\})(?: as (\S+))?$/.exec(text) ?? [];

      const permission = await client.request('session/request_permission', {
        sessionId,
        toolCall: {
          toolCallId: 'call-1',
          title: `tukod: ${tool}`,
          name: `mcp__tukod__${tool}`,
          kind: 'other',
          status: 'pending',
        },
        options: [
          {optionId: 'yes', name: 'Allow', kind: 'allow_once'},
          {optionId: 'no', name: 'Reject', kind: 'reject_once'},
        ],
      });
      seen.permissions.push(
        permission.outcome.outcome === 'selected'
          ? permission.outcome.optionId
          : 'cancelled',
      );

      let answer: string;
      try {
        const outcome = await caller.request(
          client,
          serverOf.get(sessionId) ?? 'none',
          'tools/call',
          {name: tool, arguments: JSON.parse(args) as unknown},
          {sessionId: claimed ?? sessionId},
        );
        answer = JSON.stringify(outcome);
      } catch (error) {
        answer = `refused: ${error instanceof Error ? error.message : String(error)}`;
      }
      await client.notify('session/update', {
        sessionId,
        update: {
          sessionUpdate: 'agent_message_chunk',
          content: {type: 'text', text: answer},
        },
      });
      return {stopReason: 'end_turn'};
    });
}

let agent: Agent | null = null;

async function connect(seen: Seen): Promise<Agent> {
  const pipes = streamPair();
  toolAgent(seen).connect(pipes.agent);
  agent = await connectAgent(pipes.client, new FakeProfile());
  return agent;
}

/** Clears the memory nothing uses, as happens in an app that runs a while. */
async function clearMemory(): Promise<void> {
  setFlagsFromString('--expose_gc');
  const gc = runInNewContext('gc') as () => void;
  for (let i = 0; i < 3; i += 1) {
    gc();
    await new Promise(r => setTimeout(r, 20));
  }
}

afterEach(async () => {
  await agent?.close();
  agent = null;
});

/** What the tool gave back, as the agent reported it. */
function toolResult(events: SessionEvent[]): {
  text: string | undefined;
  isError: boolean;
} {
  const message = events.find(e => e.type === 'message');
  const reply = message?.type === 'message' ? message.data.text : '';
  const outcome = JSON.parse(reply) as {
    result?: {content?: Array<{text?: string}>; isError?: boolean};
  };
  return {
    text: outcome.result?.content?.[0]?.text,
    isError: outcome.result?.isError === true,
  };
}

const ping = (ran: unknown[]): AgentTool =>
  defineTool({
    name: 'ping',
    description: 'Answers with pong and the message.',
    input: z.object({message: z.string()}),
    run: ({message}) => {
      ran.push(message);
      return Promise.resolve(`pong: ${message}`);
    },
  });

describe('tools', () => {
  it("serves a session's tools to the agent, and gives it back what they return", async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const ran: unknown[] = [];
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [ping(ran)]});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('ping {"message":"hello"}');

    expect(ran).toEqual(['hello']);
    expect(toolResult(events)).toEqual({text: 'pong: hello', isError: false});
  });

  it('closes while the agent still listens for changes to its tools, however long it has', async () => {
    const connected = await connect({resumed: [], permissions: []});
    // The one close under test.
    agent = null;
    const session = await connected.newSession({
      cwd: '/work',
      tools: [ping([])],
    });
    await session.send('listen');
    await clearMemory();

    const closed = connected.close().then(() => 'closed');

    expect(
      await Promise.race([
        closed,
        new Promise(r => setTimeout(() => r('still closing'), 1000)),
      ]),
    ).toBe('closed');
  });

  it("allows the session's own tools without asking", async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [ping([])]});
    let asked = 0;
    session.onPermission(() => {
      asked += 1;
      return 'reject';
    });

    await session.send('ping {"message":"hello"}');

    expect(asked).toBe(0);
    expect(seen.permissions).toEqual(['yes']);
  });

  it('asks as usual for a tool that is not its own', async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [ping([])]});
    session.onPermission(() => 'reject');

    await session.send('Write {}');

    expect(seen.permissions).toEqual(['no']);
  });

  it('asks canUseTool from the options about anything else', async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const asked: string[] = [];
    const session = await (
      await connect(seen)
    ).newSession({
      cwd: '/work',
      tools: [ping([])],
      canUseTool: ({toolCall}) => {
        asked.push(toolCall.title);
        return 'allow';
      },
    });

    await session.send('Write {}');

    expect(asked).toEqual(['tukod: Write']);
    expect(seen.permissions).toEqual(['yes']);
  });

  it("refuses a call that claims another session's work", async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const ran: unknown[] = [];
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [ping(ran)]});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('ping {"message":"hello"} as session-9');

    expect(ran).toEqual([]);
    const message = events.find(e => e.type === 'message');
    expect(message?.type === 'message' && message.data.text).toMatch(
      /^refused: /,
    );
  });

  it('checks the input against the tool before running it', async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const ran: unknown[] = [];
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [ping(ran)]});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('ping {"message":42}');

    expect(ran).toEqual([]);
    expect(toolResult(events).isError).toBe(true);
  });

  it("gives the agent a tool's failure as its result", async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const failing = defineTool({
      name: 'fail',
      description: 'Always fails.',
      input: z.object({}),
      run: () =>
        Promise.reject(new Error('The project already has a label "db".')),
    });
    const session = await (
      await connect(seen)
    ).newSession({cwd: '/work', tools: [failing]});
    const events: SessionEvent[] = [];
    session.onEvent(event => events.push(event));

    await session.send('fail {}');

    expect(toolResult(events)).toEqual({
      text: 'The project already has a label "db".',
      isError: true,
    });
  });
});

describe('resumeSession', () => {
  it('picks up a session by its id, in its folder, with its tools', async () => {
    const seen: Seen = {resumed: [], permissions: []};
    const ran: unknown[] = [];
    const session = await (
      await connect(seen)
    ).resumeSession('session-old', {cwd: '/work', tools: [ping(ran)]});

    expect(session.id).toBe('session-old');
    expect(seen.resumed).toEqual([{sessionId: 'session-old', cwd: '/work'}]);

    await session.send('ping {"message":"again"}');
    expect(ran).toEqual(['again']);
  });
});
