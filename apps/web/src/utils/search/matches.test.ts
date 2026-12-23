import {describe, expect, it} from 'vite-plus/test';
import {matchesOf, placesOf} from './matches';

describe('placesOf', () => {
  it('finds the words whatever their case, without those over another', () => {
    expect(placesOf('Token, token and TOKENS', 'token')).toEqual([0, 7, 17]);
    expect(placesOf('aaaa', 'aa')).toEqual([0, 2]);
  });

  it('leaves out the space around the words, and finds nothing for none', () => {
    expect(placesOf('a token', ' token ')).toEqual([2]);
    expect(placesOf('a token', '  ')).toEqual([]);
  });
});

describe('matchesOf', () => {
  it('counts each place in each part, in order, with what holds it', () => {
    expect(
      matchesOf(
        [
          {id: 'a', text: 'token token', inside: []},
          {id: 'b', text: 'nothing', inside: []},
          {id: 'c', text: 'a token', inside: ['fold']},
        ],
        'token',
      ),
    ).toEqual([
      {part: 'a', nth: 0, inside: []},
      {part: 'a', nth: 1, inside: []},
      {part: 'c', nth: 0, inside: ['fold']},
    ]);
  });
});
