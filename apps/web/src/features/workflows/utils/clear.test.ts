import {describe, expect, it} from 'vite-plus/test';
import {agent} from '../testing/fixtures';
import {clearsWhat, clearThen} from './clear';

describe('clearsWhat', () => {
  it('says the agent’s one conversation for the task ends', () => {
    expect(clearsWhat(agent('r', {name: 'Reviewer'}))).toBe(
      'Reviewer has one conversation for the whole task. This ends it.',
    );
  });
});

describe('clearThen', () => {
  it('says the next message to the agent starts a new conversation, with nothing from before', () => {
    expect(clearThen('Reviewer')).toBe(
      'The task goes on along its arrow. The next message to Reviewer starts a new conversation: its instructions and that message, nothing from before.',
    );
    expect(clearThen(null)).toBe(
      'The task goes on along its arrow. The next message to the agent starts a new conversation: its instructions and that message, nothing from before.',
    );
  });
});
