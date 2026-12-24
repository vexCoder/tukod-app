import {Layers, ScrollText, Terminal} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {SlideIn, SlideList} from '../lists/SlideList';
import {
  FileTree,
  OverviewItem,
  OverviewRow,
  OverviewSection,
  OverviewValue,
} from './Overview';

/** The lowest opacity the element is seen at over the next `ms`, frame by frame. */
function lowestOpacity(find: () => Element, ms = 400): Promise<number> {
  return new Promise(resolve => {
    let lowest = Number.POSITIVE_INFINITY;
    const end = performance.now() + ms;
    const look = () => {
      lowest = Math.min(lowest, Number(getComputedStyle(find()).opacity));
      if (performance.now() < end) requestAnimationFrame(look);
      else resolve(lowest);
    };
    look();
  });
}

describe('OverviewSection and OverviewItem', () => {
  it('head a section with its count and +, its items with what they say and their labels', async () => {
    const onAdd = vi.fn<() => void>();
    await render(
      <OverviewSection title="Rules" count={1} onAdd={onAdd}>
        <OverviewItem
          icon={ScrollText}
          label="No Xero calls"
          value="It is production: there is no sandbox."
          labels={['api']}
        />
      </OverviewSection>,
    );
    const rules = page.getByRole('region', {name: 'Rules'});

    await expect
      .element(rules.getByRole('heading', {name: 'Rules'}))
      .toBeVisible();
    await expect
      .element(rules.getByText('It is production: there is no sandbox.'))
      .toBeVisible();
    await expect.element(rules.getByText('api')).toBeVisible();
    await rules.getByRole('button', {name: 'Add to Rules'}).click();
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('says what its + adds when it is given the words', async () => {
    const onAdd = vi.fn<() => void>();
    await render(
      <OverviewSection title="People" onAdd={onAdd} addLabel="Add person">
        <p>Will</p>
      </OverviewSection>,
    );

    await page.getByRole('button', {name: 'Add person'}).click();

    await expect.element(page.getByText('Add person')).toBeVisible();
    expect(onAdd).toHaveBeenCalledOnce();
  });

  it('shows its short name, then what it says under it, 21 in and muted, its code as code', async () => {
    await render(
      <OverviewItem
        icon={Terminal}
        label="Run HQ locally"
        value="Start redis, then `npx nx serve link-hq-be` (port 3333)."
      />,
    );

    const name = page.getByText('Run HQ locally').element();
    expect(styleOf(name).color).toBe('rgb(230, 230, 232)');
    const code = page.getByText('npx nx serve link-hq-be').element();
    expect(code.tagName.toLowerCase()).toBe('code');
    expect(styleOf(code).fontFamily).toMatch(/Iosevka/);
    const value = code.parentElement!;
    expect(value.textContent).toBe(
      'Start redis, then npx nx serve link-hq-be (port 3333).',
    );
    expect(styleOf(value).color).toBe('rgb(138, 139, 145)');
    expect(styleOf(value).paddingLeft).toBe('21px');
  });

  it('shows a name that is code, like a command, mono and small', async () => {
    await render(
      <>
        <OverviewItem icon={Terminal} label="pnpm dev" mono />
        <OverviewItem icon={Terminal} label="Language" />
      </>,
    );

    const command = page.getByText('pnpm dev').element();
    expect(styleOf(command).fontFamily).toMatch(/Iosevka/);
    const plain = page.getByText('Language').element();
    expect(styleOf(plain).fontFamily).not.toMatch(/Iosevka/);
    expect(parseFloat(styleOf(command).fontSize)).toBeLessThan(
      parseFloat(styleOf(plain).fontSize),
    );
  });

  it('shows its actions while hovered, at the end of its name’s line, never wrapping', async () => {
    const onAsk = vi.fn<() => void>();
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <div style={{width: 420}}>
        <OverviewItem
          icon={ScrollText}
          label="Don’t modify shared auth: use the onboarding two-trip connect pattern instead"
          labels={['xero', 'backend']}
          onAsk={onAsk}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      </div>,
    );
    const ask = page.getByRole('button', {name: 'Ask the chat'});
    const name = page.getByText(/^Don’t modify shared auth/);

    expect(styleOf(ask.element().parentElement as Element).opacity).toBe('0');
    await name.hover();
    await expect
      .poll(() => styleOf(ask.element().parentElement as Element).opacity)
      .toBe('1');
    // One line, however long the name: the name gives way.
    expect(ask.element().getBoundingClientRect().height).toBeLessThan(20);
    await ask.click();
    await page.getByRole('button', {name: /^Edit /}).click();
    await page.getByRole('button', {name: /^Remove /}).click();

    expect([onAsk, onEdit, onRemove].map(f => f.mock.calls.length)).toEqual([
      1, 1, 1,
    ]);
  });
});

describe('OverviewRow and OverviewValue', () => {
  const at = (text: string) =>
    page.getByText(text, {exact: true}).element().getBoundingClientRect();
  const row = (width: number) => (
    <div style={{width}}>
      <OverviewRow icon={Layers} label="Framework">
        <OverviewValue
          label="Framework"
          value="Angular 20.3"
          labels={['web']}
        />
        <OverviewValue label="Framework" value="NestJS 10" />
      </OverviewRow>
    </div>
  );

  it('shows a label once, fainter, with its values down beside it, each with its own labels after it', async () => {
    await render(row(600));

    const [label, first, second] = [
      at('Framework'),
      at('Angular 20.3'),
      at('NestJS 10'),
    ];
    expect(first.left).toBe(second.left);
    expect(second.top).toBeGreaterThan(first.bottom);
    expect(first.left).toBeGreaterThan(label.right);
    expect(at('web').left).toBeGreaterThan(first.right);
    expect(at('web').top).toBeLessThan(first.bottom);
    const color = (text: string) =>
      styleOf(page.getByText(text, {exact: true}).element()).color;
    expect(color('Framework')).toBe('rgb(138, 139, 145)');
    expect(color('Angular 20.3')).toBe('rgb(230, 230, 232)');
  });

  it('puts the label over its values where there is no room beside', async () => {
    await render(row(300));

    expect(at('Angular 20.3').top).toBeGreaterThan(at('Framework').bottom);
    expect(at('NestJS 10').left).toBe(at('Angular 20.3').left);
  });

  it('wraps a long value on its own lines, never past the page', async () => {
    const long = 'Angular with signals and no zone, '.repeat(8);
    await render(
      <div style={{width: 420}} data-testid="page">
        <OverviewRow icon={Layers} label="Framework">
          <OverviewValue label="Framework" value={long} />
        </OverviewRow>
      </div>,
    );

    const area = page.getByTestId('page').element();
    expect(area.scrollWidth).toBe(area.clientWidth);
    expect(at(long.trim()).height).toBeGreaterThan(40);
  });

  it('shows a value’s actions while it is hovered, for that value only', async () => {
    const onAsk = vi.fn<() => void>();
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <OverviewRow icon={Layers} label="Database">
        <OverviewValue
          label="Database"
          value="Postgres"
          onEdit={() => undefined}
        />
        <OverviewValue
          label="Database"
          value="MongoDB"
          onAsk={onAsk}
          onEdit={onEdit}
          onRemove={onRemove}
        />
      </OverviewRow>,
    );
    const shown = (name: string) =>
      styleOf(page.getByTitle(name).element().parentElement!).opacity;

    await page.getByText('MongoDB').hover();
    await expect.poll(() => shown('Edit Database: MongoDB')).toBe('1');
    expect(shown('Edit Database: Postgres')).toBe('0');
    await page.getByRole('button', {name: 'Ask the chat'}).click();
    await page.getByRole('button', {name: 'Edit Database: MongoDB'}).click();
    await page.getByRole('button', {name: 'Remove Database: MongoDB'}).click();

    expect([onAsk, onEdit, onRemove].map(f => f.mock.calls.length)).toEqual([
      1, 1, 1,
    ]);
  });
});

describe('FileTree', () => {
  const NODES = [
    {
      id: 'apps',
      name: 'apps/',
      children: [
        {id: 'apps/desktop', name: 'desktop/', note: 'the Electron app'},
        {id: 'apps/web', name: 'web/', note: 'the screens', labels: ['ui']},
      ],
    },
    {id: 'libs', name: 'libs/'},
  ];

  it('shows the folders that matter, each with what it is for, opening and closing', async () => {
    await render(
      <FileTree label="Folders" nodes={NODES} defaultExpanded={['apps']} />,
    );
    const tree = page.getByRole('tree', {name: 'Folders'});
    const apps = tree.getByRole('treeitem', {name: /^apps\//});

    await expect.element(apps).toHaveAttribute('aria-expanded', 'true');
    await expect.element(tree.getByText('the Electron app')).toBeVisible();
    await expect.element(tree.getByText('ui')).toBeVisible();
    await tree.getByText('apps/').click();

    await expect.element(apps).toHaveAttribute('aria-expanded', 'false');
    await expect
      .element(tree.getByText('the Electron app'))
      .not.toBeInTheDocument();
  });

  it('fits a narrow page: names and notes give way, labels keep their width, nothing scrolls sideways', async () => {
    await render(
      <div style={{width: 360, overflow: 'auto'}} data-testid="page">
        <FileTree
          label="Folders"
          nodes={[
            {
              id: 'backends',
              name: 'backends/',
              note: 'link-hq-be (main API: hq, capacity, practice, engagements, dashboards, admin)',
              labels: ['backend'],
            },
          ]}
        />
      </div>,
    );

    const area = page.getByTestId('page').element();
    await expect
      .element(page.getByText('backend', {exact: true}))
      .toBeVisible();
    expect(area.scrollWidth).toBe(area.clientWidth);
    const label = page.getByText('backend', {exact: true}).element();
    expect(label.getBoundingClientRect().right).toBeLessThanOrEqual(
      area.getBoundingClientRect().right,
    );
  });

  it('moves through the folders with the arrow keys', async () => {
    await render(<FileTree label="Folders" nodes={NODES} />);

    await page.getByText('apps/').click();
    await userEvent.keyboard('{ArrowDown}');

    await expect
      .element(page.getByRole('treeitem', {name: /^desktop\//}))
      .toHaveFocus();
  });
});

describe('OverviewSection’s count', () => {
  it('ticks a number to its new value, and shows words as they are', async () => {
    function Counting() {
      const [rules, setRules] = useState(2);
      return (
        <div>
          <button type="button" onClick={() => setRules(9)}>
            More
          </button>
          <OverviewSection title="Rules" count={rules}>
            <p>Never call Xero</p>
          </OverviewSection>
          <OverviewSection title="Questions" count="1 open · 2 answered">
            <p>Q1</p>
          </OverviewSection>
        </div>
      );
    }
    await render(<Counting />);
    const count = () =>
      page.getByRole('region', {name: 'Rules'}).getByText(/^\d+$/).element()
        .textContent;

    await expect
      .element(
        page
          .getByRole('region', {name: 'Questions'})
          .getByText('1 open · 2 answered'),
      )
      .toBeVisible();
    expect(count()).toBe('2');
    await page.getByRole('button', {name: 'More'}).click();

    // It passes through the numbers between on its way, frame by frame.
    const seen = new Set<string>();
    const start = performance.now();
    while (performance.now() - start < 800) {
      seen.add(count() ?? '');
      await new Promise(requestAnimationFrame);
    }
    expect([...seen].some(n => Number(n) > 2 && Number(n) < 9)).toBe(true);
    expect(count()).toBe('9');
  });
});

describe('FileTree’s files', () => {
  it('shows a file with a file’s mark and nothing to open', async () => {
    await render(
      <FileTree
        label="Folders"
        defaultExpanded={['libs']}
        nodes={[
          {
            id: 'libs',
            name: 'libs/',
            children: [
              {id: 'libs/schema.ts', name: 'schema.ts', file: true},
              {id: 'libs/CLAUDE.md', name: 'CLAUDE.md', file: true},
            ],
          },
        ]}
      />,
    );
    const row = (name: string) => page.getByRole('treeitem', {name}).element();

    await expect
      .element(page.getByRole('treeitem', {name: 'schema.ts'}))
      .toBeVisible();
    expect(row('schema.ts').querySelector('.lucide-file-code')).not.toBeNull();
    expect(row('CLAUDE.md').querySelector('.lucide-file-text')).not.toBeNull();
    expect(row('schema.ts').querySelector('.lucide-folder')).toBeNull();
    expect(row('schema.ts').hasAttribute('aria-expanded')).toBe(false);
    expect(row('libs/').getAttribute('aria-expanded')).toBe('true');
  });
});

describe('OverviewItem’s Ask the chat', () => {
  it('sparks as it drops the fact into the composer', async () => {
    const onAsk = vi.fn<() => void>();
    await render(
      <OverviewItem icon={ScrollText} label="Never call Xero" onAsk={onAsk} />,
    );
    const ask = page.getByRole('button', {name: 'Ask the chat'});
    const spark = ask
      .element()
      .querySelector<HTMLCanvasElement>('canvas[data-click-spark]');

    await page.getByText('Never call Xero').hover();
    await ask.click();

    expect(onAsk).toHaveBeenCalledOnce();
    await expect
      .poll(() => {
        const {data} = spark!
          .getContext('2d')!
          .getImageData(0, 0, spark!.width, spark!.height);
        return data.some((value, at) => at % 4 === 3 && value > 0);
      })
      .toBe(true);
  });
});

describe('OverviewSection’s + on hover', () => {
  /** Whether the + shows: it is there at all times, but faded out. */
  const plus = (title: string) =>
    page.getByRole('button', {name: `Add to ${title}`});
  const shown = (title: string) =>
    styleOf(plus(title).element()).opacity === '1';

  it('shows its + only while the section is hovered, when asked', async () => {
    await render(
      <OverviewSection title="Goals" onAdd={() => {}} addOnHover>
        <p>People sign in with Google</p>
      </OverviewSection>,
    );

    expect(shown('Goals')).toBe(false);
    await page.getByText('People sign in with Google').hover();
    await expect.poll(() => shown('Goals')).toBe(true);
  });

  it('shows its + while the section has the focus, when asked', async () => {
    await render(
      <OverviewSection title="Goals" onAdd={() => {}} addOnHover>
        <button type="button">G1</button>
      </OverviewSection>,
    );

    page.getByRole('button', {name: 'G1'}).element().focus();

    await expect.poll(() => shown('Goals')).toBe(true);
  });

  it('shows its + at all times otherwise', async () => {
    await render(
      <OverviewSection title="Rules" onAdd={() => {}}>
        <p>Never call Xero</p>
      </OverviewSection>,
    );

    expect(shown('Rules')).toBe(true);
  });

  it('lets what is inside show with it, as an add action does', async () => {
    await render(
      <OverviewSection title="Goals">
        <p>People sign in with Google</p>
        <span className="opacity-0 transition-opacity duration-120 group-hover/section:opacity-100">
          Add goal
        </span>
      </OverviewSection>,
    );
    const add = page.getByText('Add goal').element();

    expect(styleOf(add).opacity).toBe('0');
    await page.getByText('People sign in with Google').hover();
    await expect.poll(() => styleOf(add).opacity).toBe('1');
  });
});

describe('OverviewItem in a SlideList', () => {
  function Facts({facts, editing}: {facts: string[]; editing?: string}) {
    return (
      <SlideList>
        {facts.map(fact => (
          <SlideIn key={fact}>
            {fact === editing ? (
              <input aria-label="Fact" />
            ) : (
              <OverviewItem icon={ScrollText} label={fact} />
            )}
          </SlideIn>
        ))}
      </SlideList>
    );
  }
  const item = (label: string) => () =>
    page.getByText(label).element().closest('.group')!;

  it('shows at once on the list’s first show, with nothing fading in', async () => {
    await render(<Facts facts={['Never call Xero', 'Use pnpm']} />);

    expect(await lowestOpacity(item('Never call Xero'))).toBe(1);
  });

  it('fades in when it comes back from its editor', async () => {
    const screen = await render(
      <Facts facts={['Never call Xero']} editing="Never call Xero" />,
    );
    await expect
      .element(page.getByRole('textbox', {name: 'Fact'}))
      .toBeVisible();

    await screen.rerender(<Facts facts={['Never call Xero']} />);

    expect(await lowestOpacity(item('Never call Xero'))).toBeLessThan(1);
    await expect
      .poll(() => styleOf(item('Never call Xero')()).opacity)
      .toBe('1');
  });
});
