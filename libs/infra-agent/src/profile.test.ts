import {describe, expect, it} from 'vite-plus/test';
import {AgentProfile} from './profile';
import type {AgentCommand} from './types';

class Plain extends AgentProfile {
  readonly id = 'plain';
  readonly name = 'Plain';
  command(): AgentCommand {
    return {command: 'plain'};
  }
}

describe('AgentProfile', () => {
  it('has no ask-first mode unless a profile sets one', () => {
    expect(new Plain().askFirstMode).toBeNull();
  });

  it('reads the command as the title by default', () => {
    expect(new Plain().commandOf({title: 'npm test', input: {}})).toBe(
      'npm test',
    );
  });

  it('gives no command when there is no title either', () => {
    expect(new Plain().commandOf({title: '', input: {}})).toBeNull();
  });

  it('reads no context and opens sessions with no _meta, unless a profile has its own way', async () => {
    const used: string[] = [];
    const channel = {
      sessionId: 's1',
      quietPrompt: () => {
        used.push('quietPrompt');
        return Promise.resolve('end_turn' as const);
      },
      listen: () => {
        used.push('listen');
        return () => {};
      },
      request: () => {
        used.push('request');
        return Promise.resolve(null);
      },
    };

    expect(await new Plain().readContext(channel)).toBeNull();
    expect(used).toEqual([]);
    expect(new Plain().sessionMeta()).toBeUndefined();
  });
});
