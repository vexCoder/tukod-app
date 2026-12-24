import {useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box, padding} from '../../test-layout';
import {styleOf} from '../../test-utils';
import type {ContextReportView} from './context';
import {type ContextEntry, ContextProperty} from './ContextProperty';

const REPORT: ContextReportView = {
  model: null,
  used: 538_400,
  size: 1_000_000,
  rows: [
    {name: 'System prompt', tokens: 8_200, kind: 'used'},
    {name: 'Messages', tokens: 530_200, kind: 'used'},
    {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
  ],
  details: [],
};

const ENTRIES: ContextEntry[] = [
  {
    id: 's1',
    who: 'In progress · Claude Code on W3',
    usage: {used: 538_400, size: 1_000_000},
    report: REPORT,
    read: 'read 3 min ago',
  },
  {
    id: 's2',
    who: 'Review · Claude Code on W3',
    usage: {used: 19_334, size: 1_000_000},
    read: null,
  },
];

/**
 * The property in a properties panel as the work item's page keeps it,
 * 320 wide and padded 20, at the right of the page; its picked entry's
 * breakdown a 380-wide stand-in.
 */
function Kept({
  entries = ENTRIES,
  onRead = () => {},
}: {
  entries?: ContextEntry[];
  onRead?: (id: string) => void;
}) {
  const [picked, setPicked] = useState<string | null>(null);
  return (
    <div style={{display: 'flex', justifyContent: 'flex-end'}}>
      <aside
        aria-label="Properties"
        style={{
          width: 320,
          padding: '24px 20px',
          display: 'flex',
          flexDirection: 'column',
          gap: 24,
        }}
      >
        <section aria-label="Status">Status</section>
        <ContextProperty
          entries={entries}
          picked={picked}
          onPick={setPicked}
          onRead={onRead}
          breakdown={id => (
            <section
              aria-label={`Breakdown of ${id}`}
              style={{width: 380, height: 300}}
            />
          )}
        />
      </aside>
    </div>
  );
}

const entry = (name: RegExp) => page.getByRole('button', {name});
const property = () => page.getByRole('region', {name: 'Context'});
const panel = () => page.getByRole('complementary', {name: 'Properties'});

beforeEach(async () => {
  await page.viewport(1280, 800);
});

describe('ContextProperty', () => {
  it('heads its entries Context, each with its share and when it was read', async () => {
    await render(<Kept />);

    await expect
      .element(property().getByRole('heading', {name: 'Context'}))
      .toBeVisible();
    await expect
      .element(entry(/^In progress/))
      .toHaveAccessibleName('In progress · Claude Code on W3, 54% used');
    await expect.element(page.getByText('read 3 min ago')).toBeVisible();
    await expect
      .element(entry(/^Review/))
      .toHaveAccessibleName('Review · Claude Code on W3, 2% used');
    await expect.element(page.getByText('not read yet')).toBeVisible();
  });

  it('lines its entries up with the other properties on both sides, 8 under its label, their fill 8 past them', async () => {
    await render(<Kept />);

    const first = entry(/^In progress/).element().parentElement!;
    const label = box(property().getByRole('heading').element());
    const bar = box(first.querySelector('[data-bar]')!);
    expect([bar.left, bar.right]).toEqual([label.left, label.right]);
    expect(bar.width).toBe(280);
    expect(padding(first)).toEqual([6, 8, 6, 8]);
    expect(box(first).width).toBe(296);
    expect(box(entry(/^In progress/).element()).top - label.bottom).toBe(8);
  });

  it('colours a read entry’s bar by its rows, and a live one in one segment', async () => {
    await render(<Kept />);

    const bars = [...document.querySelectorAll('[data-bar]')];
    expect(
      [...bars[0]!.querySelectorAll('[data-segment]')].map(s =>
        s.getAttribute('data-segment'),
      ),
    ).toEqual(['gray', 'blue', 'buffer']);
    expect(
      [...bars[1]!.querySelectorAll('[data-segment]')].map(s =>
        s.getAttribute('data-segment'),
      ),
    ).toEqual(['live']);
  });

  it('slides a picked entry’s breakdown out 12 left of the properties, its top with the property’s', async () => {
    await render(<Kept />);

    await entry(/^In progress/).click();

    const breakdown = page.getByRole('region', {name: 'Breakdown of s1'});
    await expect.element(breakdown).toBeVisible();
    await expect
      .element(entry(/^In progress/))
      .toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(() => box(panel().element()).left - box(breakdown.element()).right)
      .toBe(12);
    expect(box(breakdown.element()).top).toBe(box(property().element()).top);
    // The picked entry is filled; the others aren't.
    const picked = entry(/^In progress/).element().parentElement!;
    const other = entry(/^Review/).element().parentElement!;
    expect(styleOf(picked).backgroundColor).not.toBe('rgba(0, 0, 0, 0)');
    expect(styleOf(other).backgroundColor).toBe('rgba(0, 0, 0, 0)');
  });

  it('opens one breakdown at a time', async () => {
    await render(<Kept />);
    await entry(/^In progress/).click();
    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s1'}))
      .toBeVisible();

    await entry(/^Review/).click();

    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s2'}))
      .toBeVisible();
    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s1'}))
      .not.toBeInTheDocument();
  });

  it('closes the breakdown with Esc, focus back on its entry', async () => {
    await render(<Kept />);
    await entry(/^In progress/).click();
    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s1'}))
      .toBeVisible();

    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s1'}))
      .not.toBeInTheDocument();
    await expect.element(entry(/^In progress/)).toHaveFocus();
  });

  it('reads a context never read, without opening it', async () => {
    const onRead = vi.fn<(id: string) => void>();
    await render(<Kept onRead={onRead} />);

    await page.getByRole('button', {name: 'Read', exact: true}).click();

    expect(onRead).toHaveBeenCalledWith('s2');
    await expect
      .element(page.getByRole('region', {name: 'Breakdown of s2'}))
      .not.toBeInTheDocument();
  });

  it('shows no share while it isn’t known', async () => {
    await render(
      <Kept
        entries={[
          {id: 's3', who: 'Todo · Claude Code on W3', usage: null, read: null},
        ]}
      />,
    );

    await expect
      .element(page.getByRole('button', {name: 'Todo · Claude Code on W3'}))
      .toBeVisible();
    expect(document.querySelector('[data-bar]')).toBeNull();
  });
});
