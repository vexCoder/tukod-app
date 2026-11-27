import {describe, expect, it} from 'vite-plus/test';
import {ClaudeCode} from '../src/profiles/claude-code';

describe('ClaudeCode profile', () => {
  it('asks before every change', () => {
    expect(new ClaudeCode().askFirstMode).toBe('default');
  });

  it('reads the command from the tool input, falling back to the title', () => {
    const claude = new ClaudeCode();
    expect(
      claude.commandOf({title: 'x', input: {command: 'node --version'}}),
    ).toBe('node --version');
    expect(claude.commandOf({title: 'Run tests', input: {}})).toBe('Run tests');
  });

  it("starts the adapter with Node and without a parent session's Claude settings", () => {
    const command = new ClaudeCode({
      env: {
        PATH: '/bin',
        ANTHROPIC_API_KEY: 'key',
        ANTHROPIC_BASE_URL: 'http://proxy',
        CLAUDECODE: '1',
        CLAUDE_CODE_ENTRYPOINT: 'desktop',
      },
    }).command();

    expect(command.command).toBe(process.execPath);
    expect(command.args?.[0]).toMatch(
      /claude-agent-acp[\\/]dist[\\/]index\.js$/,
    );
    expect(command.env).toEqual({PATH: '/bin', ANTHROPIC_API_KEY: 'key'});
  });
});
