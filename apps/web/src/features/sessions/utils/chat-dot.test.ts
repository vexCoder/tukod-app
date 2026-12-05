import {describe, expect, it} from 'vite-plus/test';
import {chatDotOf} from './chat-dot';

const SEEN = Date.parse('2026-12-02T10:00:00Z');
const before = new Date(SEEN - 1000);
const after = new Date(SEEN + 1000);

describe('chatDotOf', () => {
  it('shows a new reply’s dot for an agent message after you last saw the chat', () => {
    expect(
      chatDotOf({
        open: false,
        status: 'idle',
        events: [
          {type: 'prompt', createdAt: before},
          {type: 'message', createdAt: after},
        ],
        seenAt: SEEN,
      }),
    ).toBe('reply');
  });

  it('shows none for replies you saw, or for what isn’t the agent’s message', () => {
    expect(
      chatDotOf({
        open: false,
        status: 'idle',
        events: [
          {type: 'message', createdAt: before},
          {type: 'prompt', createdAt: after},
          {type: 'thought', createdAt: after},
          {type: 'stop', createdAt: after},
        ],
        seenAt: SEEN,
      }),
    ).toBeNull();
  });

  it('shows the orange dot while the chat waits on you, over a reply', () => {
    expect(
      chatDotOf({
        open: false,
        status: 'waiting',
        events: [{type: 'message', createdAt: after}],
        seenAt: SEEN,
      }),
    ).toBe('waiting');
  });

  it('shows nothing while the dock is open', () => {
    expect(
      chatDotOf({
        open: true,
        status: 'waiting',
        events: [{type: 'message', createdAt: after}],
        seenAt: SEEN,
      }),
    ).toBeNull();
  });

  it('shows no reply until it knows when you last saw the chat', () => {
    expect(
      chatDotOf({
        open: false,
        status: 'working',
        events: [{type: 'message', createdAt: after}],
        seenAt: undefined,
      }),
    ).toBeNull();
  });
});
