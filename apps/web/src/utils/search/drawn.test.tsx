import {Markdown, markdownText} from '@tukod/ui';
import {afterEach, describe, expect, it} from 'vite-plus/test';
import {render} from 'vitest-browser-react';
import {mark, partIn, rangesIn, show} from './drawn';
import {placesOf} from './matches';

/** Draws the HTML on the page. */
function draw(html: string): HTMLElement {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.append(root);
  return root;
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('rangesIn', () => {
  it('finds words that go on through bold and code, but not from one block into the next', () => {
    const root = draw(
      '<div data-part="a"><p>The <b>refresh</b> <code>token</code></p><p>re</p><p>fresh token</p></div>',
    );

    expect(rangesIn(partIn(root, 'a')!, 'refresh token').map(String)).toEqual([
      'refresh token',
    ]);
  });

  it('looks past a code block’s head, a time and a part of its own', () => {
    const root = draw(
      '<div data-part="a"><figcaption>token</figcaption><pre>a token</pre><time>token</time><p data-part="b">token</p></div>',
    );

    const [only, ...more] = rangesIn(partIn(root, 'a')!, 'token');

    expect(more).toEqual([]);
    expect(only!.startContainer.parentElement!.tagName).toBe('PRE');
  });
});

describe('Markdown as it is drawn', () => {
  it('has the words markdownText says, as often, so a search lands on the one it counts', async () => {
    const text = [
      '# The token',
      'A **to**ken and `token`\nto',
      'ken, <b>token</b> ![token](https://a.b/c.png)',
      '- [x] token\n- [token](https://a.b)\n  1. token',
      '> [!WARNING]\n> The token',
      '| token | b |\n| - | - |\n| a-very-long/token/path | token |',
      '```token\nconst token = 1;\nto\nken\n```',
    ].join('\n\n');
    const {container} = await render(
      <div data-part="a">
        <Markdown text={text} />
      </div>,
    );

    for (const words of ['token', 'to', 'the token', 'long/token/path']) {
      const drawn = rangesIn(partIn(container, 'a')!, words);

      expect([words, drawn.length]).toEqual([
        words,
        placesOf(markdownText(text), words).length,
      ]);
      expect(drawn.map(r => String(r).toLowerCase())).toEqual(
        drawn.map(() => words),
      );
    }
  });
});

describe('mark', () => {
  it('marks all that was found and the one it is on, until taken away', () => {
    const root = draw('<p data-part="a">token token</p>');
    const found = rangesIn(partIn(root, 'a')!, 'token');

    const clear = mark(found, found[1]!);

    expect([...CSS.highlights.get('search')!]).toEqual(found);
    expect([...CSS.highlights.get('search-current')!]).toEqual([found[1]]);
    clear();
    expect(CSS.highlights.get('search')!.size).toBe(0);
    expect(CSS.highlights.get('search-current')!.size).toBe(0);
  });
});

describe('show', () => {
  it('scrolls every box it is in, so it is seen', () => {
    const root = draw(
      '<div style="height:300px;overflow:auto"><div style="height:1000px"></div><pre style="height:100px;overflow:auto"><div style="height:500px"></div><span data-part="a">token</span></pre><div style="height:1000px"></div></div>',
    );
    const [range] = rangesIn(partIn(root, 'a')!, 'token');
    const page = root.firstElementChild!.getBoundingClientRect();
    const block = root.querySelector('pre')!;

    show(range!);

    const at = range!.getBoundingClientRect();
    expect(at.top).toBeGreaterThan(page.top);
    expect(at.bottom).toBeLessThan(page.bottom);
    expect(at.top).toBeGreaterThanOrEqual(block.getBoundingClientRect().top);
    expect(at.bottom).toBeLessThanOrEqual(block.getBoundingClientRect().bottom);
  });
});
