import {describe, expect, it} from 'vite-plus/test';
import {typedIn} from './words';

describe('typedIn', () => {
  it.each([
    ['tuk-14 move rev', 'TUK-14', 'move rev'],
    [' TUK-14 ', 'TUK-14', ''],
    ['move TUK-14', null, 'move TUK-14'],
    ['sign-in', null, 'sign-in'],
    ['TUK-0', null, 'TUK-0'],
    ['TUK-14b', null, 'TUK-14b'],
    ['', null, ''],
  ])('reads %j', (words, key, rest) => {
    expect(typedIn(words)).toEqual({key, rest});
  });
});
