import {describe, expect, it} from 'vite-plus/test';
import {markdownText} from './markdown-text';

describe('markdownText', () => {
  it('is the words, without the marks', () => {
    expect(
      markdownText('The **refresh** `token` is in [the guide](https://a.b).'),
    ).toBe('The refresh token is in the guide.');
  });

  it('has each block, row and line on its own', () => {
    expect(
      markdownText(
        '# Title\n\none\ntwo\n\n- first\n- second\n\n```ts\nconst a = 1;\n```\n\n| a | b |\n| - | - |\n| c | d |',
      ),
    ).toBe('Title\none\ntwo\nfirst\nsecond\nconst a = 1;\na\nb\nc\nd');
  });

  it('leaves out a callout’s mark, and keeps HTML as written', () => {
    expect(markdownText('> [!WARNING]\n> Add the key')).toBe('Add the key');
    expect(markdownText('Use <Foo /> here')).toBe('Use <Foo /> here');
  });
});
