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
});
