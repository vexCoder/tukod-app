import {describe, expect, it} from 'vite-plus/test';
import {agent} from '../testing/fixtures';
import {clearsWhat, clearThen} from './clear';

describe('clearsWhat', () => {
  it('says a per-task agent’s conversation ends for the whole task', () => {
    expect(clearsWhat(agent('r', {name: 'Reviewer', scope: 'task'}))).toBe(
      "Reviewer is one per task, so this ends its conversation for the whole task. For an agent that's one per item, it ends that item's conversation only.",
    );
  });

  it('says a per-item agent’s conversation ends for that item only', () => {
    expect(clearsWhat(agent('b', {name: 'Build', scope: 'item'}))).toBe(
      "Build is one per item, so this ends that item's conversation only. For an agent that's one per task, it ends its conversation for the whole task.",
    );
  });
});

describe('clearThen', () => {
  it('says the next Send starts the agent on a new conversation, with nothing from before', () => {
    expect(clearThen('Reviewer')).toBe(
      "The item goes on along its arrow. The Send after it starts the Reviewer on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.",
    );
    expect(clearThen(null)).toBe(
      "The item goes on along its arrow. The Send after it starts the agent on a new conversation: tukod's instructions, its role, and that Send's message, nothing from before.",
    );
  });
});
