import type {SessionEventRecord} from '@tukod/infra-db';
import {describe, expect, it, vi} from 'vite-plus/test';
import {withReading} from './tool-reading';

// Like the real one: null for an agent it doesn't know.
vi.mock('@tukod/infra-agent', () => ({
  readToolUpdate: (agent: string, update: {title: string}) =>
    agent === 'claude-code' ? {description: `About ${update.title}`} : null,
}));

const event = (type: string, data: unknown): SessionEventRecord => ({
  id: 'e1',
  sessionId: 's1',
  seq: 1,
  createdAt: new Date(0),
  type,
  data,
  workItemId: null,
});

describe('withReading', () => {
  it('adds what a tool call says, beside the update as it was logged', () => {
    for (const type of ['tool_call', 'tool_update']) {
      expect(
        withReading(event(type, {title: 'npm test'}), 'claude-code'),
      ).toEqual(
        event(type, {
          title: 'npm test',
          reading: {description: 'About npm test'},
        }),
      );
    }
  });

  it('leaves every other event, and those of an agent it does not know, as they are', () => {
    const message = event('message', {title: 'npm test'});
    const call = event('tool_call', {title: 'npm test'});

    expect(withReading(message, 'claude-code')).toBe(message);
    expect(withReading(call, 'fake')).toBe(call);
  });
});
