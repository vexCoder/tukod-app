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

describe('a task, after a #', () => {
  const TASKS = [
    {key: 'TUK-14', name: 'Sign out everywhere'},
    {key: 'TUK-9', name: 'Find accounts by email'},
    {key: 'TUK-4', name: 'Move the 9 tables'},
  ];
  const keys = (term: string) => matching(TASKS, term).map(t => t.key);

  it('begins at the last # on the line, but not in a heading, a colour in a word or a second #', () => {
    expect(mentionAt('as #si', 6, '#')).toEqual({from: 3, term: 'si'});
    expect(mentionAt('# Title', 7, '#')).toBeNull();
    expect(mentionAt('##', 2, '#')).toBeNull();
    expect(mentionAt('a#9', 3, '#')).toBeNull();
    expect(mentionAt('@Build', 6, '#')).toBeNull();
  });

  it('is found by its key, its number, or a word of its title, by key first', () => {
    expect(keys('')).toEqual(['TUK-14', 'TUK-9', 'TUK-4']);
    expect(keys('tuk-1')).toEqual(['TUK-14']);
    expect(keys('9')).toEqual(['TUK-9', 'TUK-4']);
    expect(keys('ev')).toEqual(['TUK-14']);
    expect(keys('4')).toEqual(['TUK-4']);
    expect(keys('nothing')).toEqual([]);
  });

  it('is no longer listed once its key is typed whole', () => {
    expect(keys('TUK-9')).toEqual([]);
  });

  it('is put in by its key', () => {
    expect(
      withMention('as #si now', {from: 3, term: 'si'}, 'TUK-14', '#'),
    ).toEqual({
      text: 'as #TUK-14 now',
      caret: 11,
    });
  });
});

describe('a part of a task, after a #', () => {
  const ALL = [
    {key: 'S1', name: 'schema.ts'},
    {key: 'S2', name: 'users.ts'},
    {key: 'S10', name: 'menu.tsx'},
    {key: 'Q1', name: 'Should people sign up?'},
    {key: 'TUK-9', name: 'Sign out everywhere'},
  ];
  const keys = (term: string) => matching(ALL, term).map(m => m.key);

  it('is all of its kind once its letter is typed, and no other', () => {
    expect(keys('')).toEqual(['S1', 'S2', 'S10', 'Q1', 'TUK-9']);
    expect(keys('s')).toEqual(['S1', 'S2', 'S10']);
    expect(keys('Q')).toEqual(['Q1']);
    expect(keys('s1')).toEqual(['S1', 'S10']);
  });

  it('is found by its name with the tasks, and is done once typed whole', () => {
    expect(keys('sig')).toEqual(['TUK-9', 'Q1']);
    expect(keys('sch')).toEqual(['S1']);
    expect(keys('s2')).toEqual([]);
    expect(withMention('see #s', {from: 4, term: 's'}, 'S2', '#').text).toBe(
      'see #S2 ',
    );
  });
});
