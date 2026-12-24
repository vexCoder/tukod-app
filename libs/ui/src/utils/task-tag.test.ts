import {describe, expect, it} from 'vite-plus/test';
import {splitTags} from './task-tag';

describe('splitTags', () => {
  it('cuts a text at each tag, keeping all of its words', () => {
    expect(splitTags('After #TUK-9, and #tuk-14')).toEqual([
      {text: 'After '},
      {tag: 'TUK-9', text: '#TUK-9'},
      {text: ', and '},
      {tag: 'TUK-14', text: '#tuk-14'},
    ]);
  });

  it('leaves what is no tag as it is', () => {
    const plain = '# TUK-9 #fff #12 a#TUK-9 ##TUK-9 x/#TUK-9 #TUK-9b';
    expect(splitTags(plain)).toEqual([{text: plain}]);
    expect(splitTags('')).toEqual([]);
  });
});
