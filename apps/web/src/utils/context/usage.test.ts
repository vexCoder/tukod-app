import {describe, expect, it} from 'vite-plus/test';
import type {SessionEvent} from '@/lib/api';
import {usageOf} from './usage';

let id = 0;
/** One entry of a session's log. */
function event(type: string, data: unknown): SessionEvent {
  id += 1;
  return {
    id,
    sessionId: 's1',
    type,
    data,
    createdAt: new Date(2026, 10, 30, 9, id),
  } as unknown as SessionEvent;
}

const usage = (used: number, size: number) =>
  event('usage', {sessionUpdate: 'usage_update', used, size});

describe('usageOf', () => {
  it('is the last total the agent gave', () => {
    expect(
      usageOf([
        usage(12_000, 1_000_000),
        event('message', {text: 'Done', messageId: null}),
        usage(19_334, 1_000_000),
        event('tool_call', {sessionUpdate: 'tool_call'}),
      ]),
    ).toEqual({used: 19_334, size: 1_000_000});
  });

  it('is nothing while the agent has given none', () => {
    expect(usageOf([])).toBeNull();
    expect(
      usageOf([event('prompt', {text: 'Hello'}), event('other', {})]),
    ).toBeNull();
  });

  it('passes over an update without its numbers', () => {
    expect(
      usageOf([
        usage(5_000, 200_000),
        event('usage', {sessionUpdate: 'usage_update', used: 'lots'}),
      ]),
    ).toEqual({used: 5_000, size: 200_000});
  });
});
