import {afterEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Markdown} from './Markdown';

const show = (text: string) => render(<Markdown text={text} />);
const only = (selector: string) => {
  const found = document.querySelectorAll(selector);
  expect(found).toHaveLength(1);
  return found[0] as HTMLElement;
};

afterEach(() => {
  delete document.documentElement.dataset['theme'];
});

describe('Markdown', () => {
  it('shows a table as one, its header and cells in their places, bold in them too', async () => {
    await show(
      [
        '| Column | Who moves it |',
        '|---|--:|',
        '| **To do** | You |',
        '| Done | – |',
      ].join('\n'),
    );

    await expect.element(page.getByRole('table')).toBeVisible();
    const rows = page.getByRole('row').elements();
    expect(rows.map(r => [...r.children].map(c => c.textContent))).toEqual([
      ['Column', 'Who moves it'],
      ['To do', 'You'],
      ['Done', '–'],
    ]);
    expect(
      page
        .getByRole('columnheader')
        .elements()
        .map(h => styleOf(h).textAlign),
    ).toEqual(['left', 'right']);
    expect(
      styleOf(page.getByRole('cell', {name: 'You'}).element()).textAlign,
    ).toBe('right');
    expect(styleOf(only('strong')).fontWeight).toBe('600');
    expect(only('strong').textContent).toBe('To do');
  });

  it('wraps a wide table’s words to fit', async () => {
    const long = 'W:/work/LinkHQ/apps/link-hq-be/src/app/hq/jobs/queue';
    await render(
      <div style={{width: 260}}>
        <Markdown
          text={`| A | B | C |\n|---|---|---|\n| ${long} | ${long} | ${long} |`}
        />
      </div>,
    );

    const table = page.getByRole('table').element();
    expect(table.getBoundingClientRect().width).toBeLessThanOrEqual(260);
    for (const cell of page.getByRole('cell').elements()) {
      expect(cell.scrollWidth).toBeLessThanOrEqual(cell.clientWidth);
    }
  });

  it('keeps a table’s short words whole in a narrow chat', async () => {
    await render(
      <div style={{width: 320}}>
        <Markdown
          text={[
            '| Column | What it means | Who moves it out |',
            '|---|---|---|',
            '| To do | Not started | You start the first item, the workflow pulls the rest |',
            '| **Building** (max 3) | Build is working on it, or waiting | The workflow, when Build finishes |',
          ].join('\n')}
        />
      </div>,
    );

    // On one line, not split over two.
    expect(only('strong').getClientRects()).toHaveLength(1);
    expect(
      page.getByRole('table').element().getBoundingClientRect().width,
    ).toBeLessThanOrEqual(320);
  });

  it('shows lists with their marks, one inside another, and a numbered one from its start', async () => {
    await show('- One\n  - Inside\n- Two\n\nThen:\n\n3. Three\n4. Four');

    const [outer, inner, numbered] = page.getByRole('list').elements();
    expect(styleOf(outer!).listStyleType).toBe('disc');
    expect(outer!.contains(inner!)).toBe(true);
    expect(inner!.textContent?.trim()).toBe('Inside');
    expect(styleOf(numbered!).listStyleType).toBe('decimal');
    expect(numbered).toHaveProperty('start', 3);
    expect([...numbered!.children].map(i => i.textContent)).toEqual([
      'Three',
      'Four',
    ]);
    expect(styleOf(numbered!.children[0]!).display).toBe('list-item');
  });

  it('shows a checklist by what is done, without bullets', async () => {
    await show('- [x] Built\n- [ ] Tested');

    const [built, tested] = page.getByRole('listitem').elements();
    expect(
      [built, tested].map(i => [
        i!.querySelector('[role=img]')?.getAttribute('aria-label'),
        i!.textContent?.trim(),
      ]),
    ).toEqual([
      ['Done', 'Built'],
      ['Not done', 'Tested'],
    ]);
    expect(styleOf(page.getByRole('list').element()).listStyleType).toBe(
      'none',
    );
  });

  it('shows code in a line as code, and fenced code in a block with its language', async () => {
    await show('Run `pnpm test`:\n\n```ts\nconst a = 1;\n\nlog(a);\n```');

    const inline = page.getByText('pnpm test', {exact: true}).element();
    expect(inline.tagName).toBe('CODE');
    expect(styleOf(inline).fontFamily).toMatch(/Iosevka/);
    const block = page.getByRole('figure').element();
    expect(block.querySelector('figcaption')?.textContent).toBe('ts');
    expect(
      [...block.querySelectorAll('pre code > span')].map(l => l.textContent),
    ).toEqual(['const a = 1;', ' ', 'log(a);']);
  });

  it('shows code whose fence hasn’t ended yet, as while it streams in', async () => {
    await show('Run this:\n\n```bash\npnpm te');

    const block = page.getByRole('figure').element();
    expect(block.querySelector('pre')?.textContent).toBe('pnpm te');
    expect(document.body.textContent).not.toContain('```');
  });

  it('shows headings, quotes and dividers', async () => {
    await show('## Plan\n\nBefore.\n\n---\n\n> Quoted');

    const heading = page.getByRole('heading', {level: 2, name: 'Plan'});
    expect(styleOf(heading.element()).fontSize).toBe('16px');
    expect(styleOf(heading.element()).fontWeight).toBe('600');
    await expect.element(page.getByRole('separator')).toBeInTheDocument();
    expect(only('blockquote').textContent?.trim()).toBe('Quoted');
    expect(styleOf(only('blockquote')).borderLeftWidth).toBe('2px');
  });

  it('keeps a line break, and puts paragraphs apart', async () => {
    await show('First line\nsecond line\n\nNext paragraph');

    const [first, next] = document.querySelectorAll('p');
    expect(first!.querySelectorAll('br')).toHaveLength(1);
    expect(next!.textContent).toBe('Next paragraph');
    expect(
      next!.getBoundingClientRect().top - first!.getBoundingClientRect().bottom,
    ).toBe(8);
  });

  it('links to the web in a window of its own, and shows a link to anything else as words', async () => {
    await show(
      'See [docs](https://example.com/a), https://example.com/b, [App.tsx](apps/web/App.tsx) and [run](javascript:alert(1)).',
    );

    expect(
      page
        .getByRole('link')
        .elements()
        .map(l => [
          l.textContent,
          l.getAttribute('href'),
          l.getAttribute('target'),
        ]),
    ).toEqual([
      ['docs', 'https://example.com/a', '_blank'],
      ['https://example.com/b', 'https://example.com/b', '_blank'],
    ]);
    await expect.element(page.getByText('App.tsx')).toBeVisible();
    await expect.element(page.getByText('run', {exact: true})).toBeVisible();
  });

  it('fetches no picture: it links to it', async () => {
    await show('![A chart](https://example.com/chart.png)');

    await expect
      .element(page.getByRole('link', {name: 'A chart'}))
      .toHaveAttribute('href', 'https://example.com/chart.png');
    expect(document.querySelector('img')).toBeNull();
  });

  it('shows HTML as written, running none of it', async () => {
    await show('Use <b id="made">this</b>');

    expect(document.querySelector('#made')).toBeNull();
    await expect
      .element(page.getByText('Use <b id="made">this</b>'))
      .toBeVisible();
  });

  it('reads in the theme’s colours', async () => {
    await show('`code` and [docs](https://example.com)');

    expect(styleOf(only('code')).backgroundColor).toBe(rgb('#2a2b30'));
    expect(styleOf(only('code')).color).toBe(rgb('#e6e6e8'));
    expect(styleOf(only('a')).color).toBe(rgb('#6ea8fe'));

    document.documentElement.dataset['theme'] = 'wove';

    expect(styleOf(only('code')).backgroundColor).toBe(rgb('#ddd7c9'));
    expect(styleOf(only('code')).color).toBe(rgb('#17150f'));
    expect(styleOf(only('a')).color).toBe(rgb('#22528f'));
  });

  it('gives a heading more space above, and no line under it', async () => {
    await show('Before.\n\n## Plan\n\nAfter.');

    const heading = page.getByRole('heading', {name: 'Plan'}).element();
    expect(styleOf(heading).paddingTop).toBe('10px');
    expect(styleOf(heading).borderBottomWidth).toBe('0px');
  });

  it.each([
    ['WARNING', 'Warning', 'lucide-triangle-alert', '#e5734f'],
    ['CAUTION', 'Warning', 'lucide-triangle-alert', '#e5734f'],
    ['NOTE', 'Note', 'lucide-info', '#8a8b91'],
    ['IMPORTANT', 'Note', 'lucide-info', '#8a8b91'],
    ['TIP', 'Tip', 'lucide-lightbulb', '#8a8b91'],
  ])(
    'draws [!%s] as its icon and the text beside it, with no box',
    async (mark, label, icon, color) => {
      await show(
        `> [!${mark}]\n> Add **GOOGLE_CLIENT_ID** first.\n>\n> Then start it.`,
      );

      const callout = page.getByRole('note', {name: label});
      await expect.element(callout).toBeVisible();
      expect(callout.element().textContent?.trim()).toMatch(
        /^Add GOOGLE_CLIENT_ID first\.\s*Then start it\.$/,
      );
      const drawn = callout.element().querySelector('svg')!;
      expect(drawn.classList).toContain(icon);
      expect(styleOf(drawn).color).toBe(rgb(color));
      const box = styleOf(callout.element());
      expect([box.borderLeftWidth, box.backgroundColor]).toEqual([
        '0px',
        'rgba(0, 0, 0, 0)',
      ]);
      // In the message's own colour, not a quote's.
      expect(box.color).toBe(styleOf(callout.element().parentElement!).color);
    },
  );

  it('draws a callout whose words are a paragraph of their own', async () => {
    await show('> [!warning]\n>\n> Back it up.');

    expect(
      page.getByRole('note', {name: 'Warning'}).element().textContent?.trim(),
    ).toBe('Back it up.');
  });

  it('keeps an ordinary quote a quote, and a mark GitHub doesn’t know its words', async () => {
    await show('> [!LATER]\n> Look at it.\n\n**Warning: this is bold.**');

    expect(only('blockquote').textContent?.trim()).toBe(
      '[!LATER]\nLook at it.',
    );
    expect(page.getByRole('note').elements()).toEqual([]);
  });
});
