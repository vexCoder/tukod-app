import {describe, expect, it} from 'vite-plus/test';
import {activityOf, newestFirst} from './activity';

const at = (time: string) => new Date(`2026-12-02T${time}:00Z`);

describe('activityOf', () => {
  it('is when its log last had something, or else when it last changed', () => {
    const chat = {id: 'c1', updatedAt: at('09:00')};

    expect(activityOf(chat, {c1: at('10:30')})).toEqual(at('10:30'));
    expect(activityOf(chat, {c1: null})).toEqual(at('09:00'));
    expect(activityOf(chat, {})).toEqual(at('09:00'));
  });
});

describe('newestFirst', () => {
  it('lists the chat that last did something first', () => {
    const chats = [
      {id: 'deploy', updatedAt: at('09:00')},
      {id: 'review', updatedAt: at('09:10')},
      {id: 'blank', updatedAt: at('09:20')},
    ];

    const ids = newestFirst(chats, {
      deploy: at('11:00'),
      review: at('10:00'),
    }).map(chat => chat.id);

    expect(ids).toEqual(['deploy', 'review', 'blank']);
  });

  it('puts the one made later first when two did something at once', () => {
    const chats = [
      {id: 'first', updatedAt: at('09:00')},
      {id: 'second', updatedAt: at('09:00')},
    ];

    expect(newestFirst(chats, {}).map(chat => chat.id)).toEqual([
      'second',
      'first',
    ]);
  });

  it('leaves the list it was given as it was', () => {
    const chats = [
      {id: 'a', updatedAt: at('09:00')},
      {id: 'b', updatedAt: at('10:00')},
    ];

    newestFirst(chats, {});

    expect(chats.map(chat => chat.id)).toEqual(['a', 'b']);
  });
});
