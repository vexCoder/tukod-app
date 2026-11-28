import {describe, expect, it} from 'vite-plus/test';
import {ClaudeCode} from './claude-code';

describe('ClaudeCode', () => {
  it('asks before every change', () => {
    expect(new ClaudeCode().askFirstMode).toBe('default');
  });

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
