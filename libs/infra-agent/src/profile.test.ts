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
  it('reads the command as the title by default', () => {
    expect(new Plain().commandOf({title: 'npm test', input: {}})).toBe(
      'npm test',
    );
  });

  it('gives no command when there is no title either', () => {
    expect(new Plain().commandOf({title: '', input: {}})).toBeNull();
  });

  it("takes a tool's name from ACP's field, no description and the output as it came", () => {
    const plain = new Plain();

    expect(plain.toolOf({toolCallId: 'c1', name: 'Shell'})).toBe('Shell');
    expect(plain.toolOf({toolCallId: 'c1'})).toBeNull();
    expect(
      plain.descriptionOf({tool: 'Shell', input: {description: 'Look'}}),
    ).toBeNull();
    expect(
      plain.outputOf({
        tool: 'Shell',
        text: '```\nok\n```',
        ended: true,
        failed: false,
      }),
    ).toBe('```\nok\n```');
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
      lastUsage: () => {
        used.push('lastUsage');
        return null;
      },
    };

    expect(await new Plain().readContext(channel)).toBeNull();
    expect(used).toEqual([]);
    expect(new Plain().sessionParams({cwd: '/work'}, 'new')).toEqual({});
    // tukod's instructions go where ACP's own field takes them.
    expect(
      new Plain().sessionParams(
        {cwd: '/work', systemPrompt: {mode: 'append', text: 'Be brief.'}},
        'new',
      ),
    ).toEqual({
      systemPrompt: {
        mode: 'append',
        content: [{type: 'text', text: 'Be brief.'}],
      },
    });
    // A session picked up again keeps the instructions it started with.
    expect(
      new Plain().sessionParams(
        {cwd: '/work', systemPrompt: {mode: 'append', text: 'Be brief.'}},
        'resume',
      ),
    ).toEqual({});
  });
});
