import {describe, expect, it} from 'vite-plus/test';
import {blankChat, chatName} from './name';

describe('chatName', () => {
  it('is the first line of its first message, or New chat until one is sent', () => {
    expect(chatName({title: 'Plan the k8s deploy'})).toBe(
      'Plan the k8s deploy',
    );
    expect(chatName({title: null})).toBe('New chat');
  });
});

describe('blankChat', () => {
  it('is the chat nothing has been sent in yet, if there is one', () => {
    const named = {id: 'c1', title: 'Plan the deploy'};
    const blank = {id: 'c2', title: null};

    expect(blankChat([named, blank])).toBe(blank);
    expect(blankChat([named])).toBeUndefined();
    expect(blankChat([])).toBeUndefined();
  });
});
