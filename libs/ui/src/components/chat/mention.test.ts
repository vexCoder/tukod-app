import {describe, expect, it} from 'vite-plus/test';
import {matching, mentionAt, withMention} from './mention';

const NAMES = ['Build', 'Reviewer', 'Build lead', 'Test page'].map(name => ({
  name,
}));
const found = (term: string) => matching(NAMES, term).map(m => m.name);

describe('mentionAt', () => {
  it('is what follows the last @ up to the caret', () => {
    expect(mentionAt('@', 1)).toEqual({from: 0, term: ''});
    expect(mentionAt('ask @Rev', 8)).toEqual({from: 4, term: 'Rev'});
    expect(mentionAt('@Build ask @Rev now', 15)).toEqual({
      from: 11,
      term: 'Rev',
    });
    // A name may have a space in it.
    expect(mentionAt('(@Build le', 10)).toEqual({from: 1, term: 'Build le'});
  });

  it('is none without an @, before it, in an email, after a space or on another line', () => {
    expect(mentionAt('ask', 3)).toBeNull();
    expect(mentionAt('ask @Rev', 3)).toBeNull();
    expect(mentionAt('me@site', 7)).toBeNull();
    expect(mentionAt('3@site', 6)).toBeNull();
    expect(mentionAt('5 @ home', 5)).toBeNull();
    expect(mentionAt('@Rev\nnow', 8)).toBeNull();
  });
});

describe('matching', () => {
  it('gives those with a word that starts so, a first word before a later one', () => {
    expect(found('')).toEqual(['Build', 'Reviewer', 'Build lead', 'Test page']);
    expect(found('bu')).toEqual(['Build', 'Build lead']);
    expect(found('P')).toEqual(['Test page']);
    expect(found('l')).toEqual(['Build lead']);
    expect(found('uild')).toEqual([]);
  });

  it('gives none once a name is typed whole, unless another starts with it', () => {
    expect(found('reviewer')).toEqual([]);
    expect(found('build')).toEqual(['Build', 'Build lead']);
    expect(found('build lead')).toEqual([]);
  });
});

describe('withMention', () => {
  it('puts the name in place of what was typed, one space after it', () => {
    expect(withMention('ask @re', {from: 4, term: 're'}, 'Reviewer')).toEqual({
      text: 'ask @Reviewer ',
      caret: 14,
    });
    expect(
      withMention('ask @re now', {from: 4, term: 're'}, 'Reviewer'),
    ).toEqual({text: 'ask @Reviewer now', caret: 14});
  });
});
