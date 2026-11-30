import {ScrollText, Terminal} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {TagPicker} from '../marks/TagPicker';
import {FileTree, OverviewItem, OverviewSection} from './Overview';

describe('OverviewSection and OverviewItem', () => {
  it('head a section with its count and +, its items with their hints and tags', async () => {
    const onAdd = vi.fn<() => void>();
    await render(
      <OverviewSection title="Rules" count={1} onAdd={onAdd}>
        <OverviewItem
          icon={ScrollText}
          label="Never call Xero"
          description="It is production: there is no sandbox."
          tags={['api']}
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

  it('shows a command in mono, its actions while hovered', async () => {
    const onAsk = vi.fn<() => void>();
    const onEdit = vi.fn<() => void>();
    const onRemove = vi.fn<() => void>();
    await render(
      <OverviewItem
        icon={Terminal}
        label="pnpm test"
        mono
        note="runs the unit and integration tests"
        onAsk={onAsk}
        onEdit={onEdit}
        onRemove={onRemove}
      />,
    );
    const ask = page.getByRole('button', {name: 'Ask the chat'});

    expect(styleOf(page.getByText('pnpm test').element()).fontFamily).toContain(
      'Iosevka',
    );
    expect(styleOf(ask.element().parentElement as Element).opacity).toBe('0');
    await page.getByText('pnpm test').hover();
    await expect
      .poll(() => styleOf(ask.element().parentElement as Element).opacity)
      .toBe('1');
    await ask.click();
    await page.getByRole('button', {name: 'Edit pnpm test'}).click();
    await page.getByRole('button', {name: 'Remove pnpm test'}).click();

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
        {id: 'apps/web', name: 'web/', note: 'the screens', tags: ['ui']},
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

  it('moves through the folders with the arrow keys', async () => {
    await render(<FileTree label="Folders" nodes={NODES} />);

    await page.getByText('apps/').click();
    await userEvent.keyboard('{ArrowDown}');

    await expect
      .element(page.getByRole('treeitem', {name: /^desktop\//}))
      .toHaveFocus();
  });
});

describe('TagPicker', () => {
  it('takes tags off with their ×, and adds them from its +', async () => {
    const onChange = vi.fn<(value: string[]) => void>();
    function Kept() {
      const [value, setValue] = useState(['t1']);
      return (
        <TagPicker
          tags={[
            {id: 't1', label: 'db'},
            {id: 't2', label: 'api'},
          ]}
          value={value}
          onValueChange={next => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }
    await render(<Kept />);

    await page.getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'api'}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Remove db'}).click();

    expect(onChange.mock.calls).toEqual([[['t1', 't2']], [['t2']]]);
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
