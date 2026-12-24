import {describe, expect, it} from 'vite-plus/test';
import type {AgentChannel, StopReason} from '../types';
import {InvalidContextReportError} from '../context-report';
import {ClaudeCode, toReport} from './claude-code';

describe('ClaudeCode', () => {
  it('reads the command from the tool input', () => {
    expect(
      new ClaudeCode().commandOf({
        title: 'Show version',
        input: {command: 'node --version'},
      }),
    ).toBe('node --version');
  });

  it('falls back to the title when the input has no command line', () => {
    const claude = new ClaudeCode();
    expect(claude.commandOf({title: 'Run tests', input: {}})).toBe('Run tests');
    expect(claude.commandOf({title: 'Run tests', input: {command: 42}})).toBe(
      'Run tests',
    );
    expect(claude.commandOf({title: 'Run tests', input: null})).toBe(
      'Run tests',
    );
  });
});

/** What `/context`'s message carries as data, in Claude Code's own names. */
const usage = {
  model: 'claude-opus-5-5',
  total_tokens: 538_400,
  raw_max_tokens: 1_000_000,
  percentage: 54,
  categories: [
    {name: 'System prompt', tokens: 4_100, kind: 'used'},
    {name: 'Free space', tokens: 428_600, kind: 'free'},
  ],
  mcp_tools: [{name: 'mcp__tukod__finish', server_name: 'tukod', tokens: 900}],
  memory_files: [{path: 'CLAUDE.md', type: 'Project', tokens: 1_900}],
  agents: [{agent_type: 'reviewer', source: 'projectSettings', tokens: 70}],
  skills: [
    {name: 'deploy', source: 'plugin', plugin_name: 'ops', tokens: 40},
    {name: 'notes', source: 'userSettings', tokens: 20},
  ],
};

/** The adapter's `_claude/sdkMessage` for it: Claude Code's own message. */
const forwarded = (sessionId: string, carries = usage) => ({
  sessionId,
  message: {
    type: 'assistant',
    message: {content: [{type: 'text', text: '## Context Usage'}]},
    context_usage: carries,
  },
});

describe('toReport', () => {
  it('maps /context’s data into tukod’s report: categories as rows, its lists as detail groups', () => {
    expect(toReport(forwarded('acp-1'), 'acp-1')).toEqual({
      model: 'claude-opus-5-5',
      used: 538_400,
      size: 1_000_000,
      rows: [
        {name: 'System prompt', tokens: 4_100, kind: 'used'},
        {name: 'Free space', tokens: 428_600, kind: 'free'},
      ],
      details: [
        {
          name: 'MCP tools',
          items: [{name: 'mcp__tukod__finish', tokens: 900, from: 'tukod'}],
        },
        {
          name: 'Memory files',
          items: [{name: 'CLAUDE.md', tokens: 1_900, from: 'Project'}],
        },
        {
          name: 'Custom agents',
          items: [{name: 'reviewer', tokens: 70, from: 'projectSettings'}],
        },
        {
          name: 'Skills',
          items: [
            // A plugin's skill comes from its plugin; any other, its source.
            {name: 'deploy', tokens: 40, from: 'ops'},
            {name: 'notes', tokens: 20, from: 'userSettings'},
          ],
        },
      ],
    });
  });

  it('leaves out a list with nothing in it', () => {
    const report = toReport(
      forwarded('acp-1', {...usage, mcp_tools: [], agents: []}),
      'acp-1',
    ) as {details: Array<{name: string}>};

    expect(report.details.map(d => d.name)).toEqual(['Memory files', 'Skills']);
  });

  it('takes /context’s data without its lists as having none', () => {
    const {mcp_tools, memory_files, agents, skills, ...bare} = usage;
    void [mcp_tools, memory_files, agents, skills];

    expect(
      toReport(forwarded('acp-1', bare as typeof usage), 'acp-1'),
    ).toMatchObject({
      details: [],
    });
  });

  it('refuses /context’s data not in Claude Code’s shape, naming its fields', () => {
    const garbled = {...usage, total_tokens: 'many', mcp_tools: 'oops'};
    const read = () =>
      toReport(forwarded('acp-1', garbled as unknown as typeof usage), 'acp-1');

    expect(read).toThrow(InvalidContextReportError);
    expect(read).toThrow(/Claude Code's context_usage/);
    expect(read).toThrow(/total_tokens/);
    expect(read).toThrow(/mcp_tools/);
  });

  it('is nothing from another session’s report, or any other message', () => {
    expect(toReport(forwarded('acp-2'), 'acp-1')).toBeNull();
    expect(
      toReport(
        {sessionId: 'acp-1', message: {type: 'assistant', message: {}}},
        'acp-1',
      ),
    ).toBeNull();
    expect(toReport({sessionId: 'acp-1'}, 'acp-1')).toBeNull();
    expect(toReport(null, 'acp-1')).toBeNull();
  });
});

describe('ClaudeCode’s context', () => {
  /**
   * A channel to a session, acp-1, whose agent answers `/context` by sending
   * these notifications as the adapter would, then ending the turn.
   */
  function channelSending(...notifications: unknown[]) {
    const listeners = new Map<string, Set<(params: unknown) => void>>();
    const quiet: string[] = [];
    const channel: AgentChannel = {
      sessionId: 'acp-1',
      quietPrompt(text): Promise<StopReason> {
        quiet.push(text);
        for (const params of notifications) {
          for (const listener of listeners.get('_claude/sdkMessage') ?? []) {
            listener(params);
          }
        }
        return Promise.resolve('end_turn');
      },
      listen(method, handler) {
        const set = listeners.get(method) ?? new Set();
        listeners.set(method, set);
        set.add(handler);
        return () => set.delete(handler);
      },
      request: () =>
        Promise.reject(new Error('Claude Code has no such request.')),
      lastUsage: () => null,
    };
    const listening = () =>
      [...listeners.values()].reduce((n, set) => n + set.size, 0);
    return {channel, quiet, listening};
  }

  it('asks the adapter for Claude Code’s raw messages as each session opens, with its instructions and auto-compact when given: off, its own window, or a number of tokens', () => {
    const claude = new ClaudeCode();
    const raw = {emitRawSDKMessages: [{type: 'assistant'}]};

    expect(claude.sessionParams({cwd: '/work'}, 'new')).toEqual({
      _meta: {claudeCode: raw},
    });
    expect(
      claude.sessionParams(
        {
          cwd: '/work',
          systemPrompt: {mode: 'append', text: 'Be brief.'},
          autoCompact: 'off',
        },
        'new',
      ),
    ).toEqual({
      _meta: {
        claudeCode: {
          ...raw,
          options: {settings: {autoCompactEnabled: false}},
        },
      },
      systemPrompt: {
        mode: 'append',
        content: [{type: 'text', text: 'Be brief.'}],
      },
    });
    expect(
      claude.sessionParams(
        {
          cwd: '/work',
          systemPrompt: {mode: 'append', text: 'Be brief.'},
          autoCompact: 'auto',
        },
        'resume',
      ),
    ).toEqual({
      _meta: {
        claudeCode: {
          ...raw,
          options: {
            settings: {autoCompactEnabled: true, autoCompactWindow: 'auto'},
          },
        },
      },
    });
    expect(
      claude.sessionParams({cwd: '/work', autoCompact: 400_000}, 'new'),
    ).toMatchObject({
      _meta: {
        claudeCode: {
          options: {
            settings: {autoCompactEnabled: true, autoCompactWindow: 400_000},
          },
        },
      },
    });
  });

  it('runs /context quietly and maps its own session’s report, then stops listening', async () => {
    const {channel, quiet, listening} = channelSending(
      {sessionId: 'acp-1', message: {type: 'assistant', message: {}}},
      forwarded('acp-1'),
      // Another session's, which isn't this one's to take.
      forwarded('acp-2', {...usage, total_tokens: 1}),
    );

    const report = await new ClaudeCode().readContext(channel);

    expect(quiet).toEqual(['/context']);
    expect(report).toEqual(toReport(forwarded('acp-1'), 'acp-1'));
    expect(report).toMatchObject({used: 538_400});
    expect(listening()).toBe(0);
  });

  it('fails the read when its report isn’t in Claude Code’s shape, still letting go', async () => {
    const {channel, listening} = channelSending(
      forwarded('acp-1', {
        ...usage,
        raw_max_tokens: 'big',
      } as unknown as typeof usage),
    );

    await expect(new ClaudeCode().readContext(channel)).rejects.toThrow(
      /raw_max_tokens/,
    );
    expect(listening()).toBe(0);
  });

  it('is null when no report comes', async () => {
    const {channel} = channelSending();

    expect(await new ClaudeCode().readContext(channel)).toBeNull();
  });

  it("knows a tool by its name, or the adapter's own where the update has none", () => {
    const claude = new ClaudeCode();

    expect(claude.toolOf({toolCallId: 'c1', name: 'Bash'})).toBe('Bash');
    expect(
      claude.toolOf({
        toolCallId: 'c1',
        _meta: {claudeCode: {toolName: 'mcp__tukod__get_board'}},
      }),
    ).toBe('mcp__tukod__get_board');
    expect(claude.toolOf({toolCallId: 'c1'})).toBeNull();
  });

  it("reads a command's description, and no other tool's", () => {
    const claude = new ClaudeCode();
    const of = (tool: string, input: unknown) =>
      claude.descriptionOf({tool, input});

    expect(
      of('Bash', {command: 'npm test', description: 'Run the tests'}),
    ).toBe('Run the tests');
    expect(of('PowerShell', {command: 'ls'})).toBeNull();
    // An agent's task and a tag have a description too, which isn't what it does.
    expect(
      of('Task', {description: 'Find the bug', prompt: 'Look'}),
    ).toBeNull();
    expect(of('Bash', null)).toBeNull();
    expect(of('ToolSearch', {query: 'select:x'})).toBe('Loaded its tools');
  });

  it('says what a tool does and to what, from its name and its input', () => {
    const claude = new ClaudeCode();
    const of = (tool: string | null, rawInput?: unknown, response?: unknown) =>
      claude.deedOf({
        tool,
        update: {
          toolCallId: 'c1',
          rawInput,
          _meta: {claudeCode: {toolResponse: response}},
        },
      });

    expect(of('WebSearch', {query: 'oauth state'})).toEqual({
      act: 'search_web',
      to: 'oauth state',
    });
    expect(of('Grep', {pattern: 'verify', path: 'src'})).toEqual({
      act: 'search_text',
      to: 'verify',
      in: 'src',
    });
    expect(of('Agent', {description: 'Find the check', prompt: 'x'})).toEqual({
      act: 'ask_helper',
      to: 'Find the check',
    });
    // Its input often comes only in a later update.
    expect(of('Skill', {})).toEqual({act: 'load_skill'});
    expect(of('mcp__linear__get_issue', {id: 'J1210'})).toEqual({
      act: 'use_app',
      app: 'linear',
      to: 'get_issue',
    });
    // Only what it answers says whether there was such a file.
    expect(of('Write', {file_path: 'a.ts'})).toBeNull();
    expect(of('Write', {file_path: 'a.ts'}, {type: 'update'})).toBeNull();
    expect(of('Write', {file_path: 'a.ts'}, {type: 'create'})).toEqual({
      act: 'create_file',
    });
    expect(of('Bash', {command: 'ls'})).toBeNull();
    expect(of(null)).toBeNull();
  });

  it('takes a file’s own lines from what Read answers, not the numbered text', () => {
    const claude = new ClaudeCode();
    const of = (tool: string, toolResponse: unknown) =>
      claude.fileOf({
        tool,
        update: {toolCallId: 'c1', _meta: {claudeCode: {toolResponse}}},
      });
    const file = {
      filePath: 'W:\\a.ts',
      content: '1\tone\ntwo',
      numLines: 2,
      startLine: 40,
      totalLines: 90,
    };

    expect(of('Read', {type: 'text', file})).toEqual({
      path: 'W:\\a.ts',
      text: '1\tone\ntwo',
      from: 40,
      part: true,
    });
    expect(
      of('Read', {type: 'text', file: {...file, startLine: 1, totalLines: 2}}),
    ).toMatchObject({from: 1, part: false});
    expect(of('Read', {type: 'image', file: {base64: ''}})).toBeNull();
    expect(of('Read', undefined)).toBeNull();
    expect(of('Edit', {type: 'text', file})).toBeNull();
  });

  it("takes the one outer fence off a command's output, and leaves everything else", () => {
    const claude = new ClaudeCode();
    const of = (
      text: string,
      {tool = 'Bash', ended = true, failed = false} = {},
    ) => claude.outputOf({tool, text, ended, failed});

    expect(of('```console\n$ ok\n\n  2 passed\n```')).toBe(
      '$ ok\n\n  2 passed',
    );
    // A failed command's fence has no name.
    expect(of('```\nExit code 1\n```')).toBe('Exit code 1');
    // A longer one, around output with a fence of its own.
    expect(of('````console\n# Notes\n```ts\nlet a;\n```\n````')).toBe(
      '# Notes\n```ts\nlet a;\n```',
    );
    expect(of('```console\n\n```')).toBe('');
    expect(of('no fence')).toBe('no fence');
    expect(of('```ts\nlet a;\n```', {tool: 'Read'})).toBe('```ts\nlet a;\n```');
    // Why any other tool failed comes in one too.
    expect(of('```\nNo such file.\n```', {tool: 'Read', failed: true})).toBe(
      'No such file.',
    );
  });

  it("doesn't take the description shown before a command has output for its output", () => {
    const claude = new ClaudeCode();

    expect(
      claude.outputOf({
        tool: 'Bash',
        text: 'Run the tests',
        ended: false,
        failed: false,
      }),
    ).toBe('');
    // What a command has printed so far is in its fence.
    expect(
      claude.outputOf({
        tool: 'Bash',
        text: '```console\n1 passed\n```',
        ended: false,
        failed: false,
      }),
    ).toBe('1 passed');
  });
});
