import {describe, expect, it} from 'vite-plus/test';
import {namedBy, splitTags} from './task-tag';

describe('splitTags', () => {
  it('cuts at a comment on the changes, by its number', () => {
    expect(splitTags('See #c1 and #TUK-2-C3')).toEqual([
      {text: 'See '},
      {tag: 'C1', text: '#c1'},
      {text: ' and '},
      {tag: 'TUK-2-C3', text: '#TUK-2-C3'},
    ]);
  });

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

  it('cuts at a part of a task too, its own or another’s', () => {
    expect(splitTags('#S1, #q12 and #tuk-9-w3')).toEqual([
      {tag: 'S1', text: '#S1'},
      {text: ', '},
      {tag: 'Q12', text: '#q12'},
      {text: ' and '},
      {tag: 'TUK-9-W3', text: '#tuk-9-w3'},
    ]);
    const plain = '#S #S0 #X1 #S1b #W2024a ##S1 a#S1';
    expect(splitTags(plain)).toEqual([{text: plain}]);
    // Only the task: there is no such part.
    expect(splitTags('#TUK-9-X1')).toEqual([
      {tag: 'TUK-9', text: '#TUK-9'},
      {text: '-X1'},
    ]);
  });
});

describe('namedBy', () => {
  it('is a task, a part of one, or a part of the one it is in', () => {
    expect(namedBy('TUK-9')).toEqual({task: 'TUK-9'});
    expect(namedBy('TUK-9-W3')).toEqual({task: 'TUK-9', part: 'W3'});
    expect(namedBy('S12')).toEqual({part: 'S12'});
    expect(namedBy('C1')).toEqual({part: 'C1'});
    // A project's key may look like a part's.
    expect(namedBy('W3-5')).toEqual({task: 'W3-5'});
    expect(namedBy('W3-5-S1')).toEqual({task: 'W3-5', part: 'S1'});
  });
});
