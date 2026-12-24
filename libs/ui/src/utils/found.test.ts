import {describe, expect, it} from 'vite-plus/test';
import {hasWords, nearFound, piecesOf} from './found';

/** The text with what was found in brackets. */
const marked = (text: string, words: string) =>
  piecesOf(text, words)
    .map(({text: said, found}) => (found ? `[${said}]` : said))
    .join('');

describe('piecesOf', () => {
  it.each([
    ['Sign in with Google', 'sign', '[Sign] in with Google'],
    ['Design the sign-in', 'sign', 'Design the [sign]-in'],
    ['Sign in with Google', 'goo SIGN', '[Sign] in with [Goo]gle'],
    ['Café menu', 'cafe', '[Café] menu'],
    ['Move auth/session.ts', 'session.ts', 'Move auth/[session].[ts]'],
    ['signsign sign', 'sign', '[sign]sign [sign]'],
    ['Sign 🎉 party', 'party', 'Sign 🎉 [party]'],
    ['Nothing here', '', 'Nothing here'],
    ['Nothing here', '--', 'Nothing here'],
    ['', 'sign', ''],
  ])('finds in %j the words %j', (text, words, expected) => {
    expect(marked(text, words)).toBe(expected);
  });
});

describe('nearFound', () => {
  it.each([
    ['how it starts already', 'Two sign in', 'sign', 'Two sign in'],
    [
      'the words just before it',
      'Two services with no client count as a duplicate one',
      'dup',
      '…count as a duplicate one',
    ],
    [
      'all when nothing is found',
      'Two services here',
      'dup',
      'Two services here',
    ],
    [
      'part of a long word',
      'src/app/engagements/sign',
      'sign',
      '…ngagements/sign',
    ],
  ])('is %s', (_, text, words, expected) => {
    expect(nearFound(text, words, 11)).toBe(expected);
  });
});

describe('hasWords', () => {
  it('needs every word, each at the start of one', () => {
    expect(hasWords('Move to Review', 'mo rev')).toBe(true);
    expect(hasWords('Move to Review', 'mo done')).toBe(false);
    expect(hasWords('Move to Review', 'view')).toBe(false);
  });

  it('is so of any text while nothing is typed', () => {
    expect(hasWords('Move', ' ')).toBe(true);
  });
});
