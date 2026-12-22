import {describe, expect, it} from 'vite-plus/test';
import {withAdded} from './lists';

describe('withAdded', () => {
  it('puts the new one at the end', () => {
    expect(withAdded([{id: 'a'}, {id: 'b'}], {id: 'c'})).toEqual([
      {id: 'a'},
      {id: 'b'},
      {id: 'c'},
    ]);
  });

  it('keeps the one already there, as the stream told of it, rather than adding it twice', () => {
    expect(
      withAdded(
        [
          {id: 'a', n: 1},
          {id: 'b', n: 2},
        ],
        {id: 'a', n: 3},
      ),
    ).toEqual([
      {id: 'a', n: 1},
      {id: 'b', n: 2},
    ]);
  });

  it('is the new one alone when there was no list', () => {
    expect(withAdded(undefined, {id: 'a'})).toEqual([{id: 'a'}]);
  });
});
