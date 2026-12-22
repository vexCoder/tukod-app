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
  it('says the next Send starts the agent on a new conversation, with nothing from before', () => {
    expect(clearThen('Reviewer')).toBe(
      "The task goes on along its arrow. The Send after it starts the Reviewer on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.",
    );
    expect(clearThen(null)).toBe(
      "The task goes on along its arrow. The Send after it starts the agent on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.",
    );
  });
});
