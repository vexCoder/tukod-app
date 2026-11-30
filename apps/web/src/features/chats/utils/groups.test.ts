import {describe, expect, it} from 'vite-plus/test';
import {groupChats} from './groups';

describe('groupChats', () => {
  it('groups waiting on you, working, then idle, leaving out empty ones', () => {
    const groups = groupChats([
      {id: 'a', status: 'idle'},
      {id: 'b', status: 'waiting'},
    ] as const);

    expect(groups.map(g => [g.status, g.title])).toEqual([
      ['waiting', 'Waiting on you'],
      ['idle', 'Idle'],
    ]);
  });

  it('numbers each chat in the order they were made, newest first in its group', () => {
    const groups = groupChats([
      {id: 'a', status: 'idle'},
      {id: 'b', status: 'working'},
      {id: 'c', status: 'idle'},
      {id: 'd', status: 'idle'},
    ] as const);

    expect(
      groups.map(g => g.chats.map(({chat, number}) => [chat.id, number])),
    ).toEqual([
      [['b', 2]],
      [
        ['d', 4],
        ['c', 3],
        ['a', 1],
      ],
    ]);
  });

  it('has no groups for no chats', () => {
    expect(groupChats([])).toEqual([]);
  });
});
