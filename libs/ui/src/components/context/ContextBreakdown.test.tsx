import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box, padding} from '../../test-layout';
import {sameColor, styleOf} from '../../test-utils';
import type {ContextReportView} from './context';
import {ContextBreakdown, DETAIL_ITEMS} from './ContextBreakdown';

// The design's measurements and colours (design/tukod.figcraft,
// Components — Context › Context breakdown).
const RAISED = '#0d0d0f'; // bg/raised
const EDGE = '#1e1f23'; // border/default
const SUNKEN = '#070708'; // bg/sunken
// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';
const NEEDS_YOU = '#e5734f';

/** Claude Code's report of a 1M window, mapped to tukod's shape. */
const REPORT: ContextReportView = {
  model: 'claude-opus-5-5',
  used: 538_400,
  size: 1_000_000,
  rows: [
    {name: 'System prompt', tokens: 8_200, kind: 'used'},
    {name: 'Messages', tokens: 530_200, kind: 'used'},
    {name: 'Free space', tokens: 428_600, kind: 'free'},
    {name: 'Autocompact buffer', tokens: 33_000, kind: 'buffer'},
    {name: 'MCP tools', tokens: 6_700, kind: 'deferred'},
  ],
  details: [
    {
      name: 'MCP tools',
      items: Array.from({length: DETAIL_ITEMS + 2}, (_, i) => ({
        name: `tool_${i + 1}`,
        tokens: 800,
        from: 'figcraft',
      })),
    },
    {
      name: 'Memory files',
      items: [{name: 'CLAUDE.md', tokens: 457, from: 'Project'}],
    },
  ],
};

const panel = (who = 'Claude Code on W3') =>
  page.getByRole('region', {name: `Context of ${who}`});
const cells = () => [...document.querySelectorAll('[data-cell]')];
const footer = () => panel().element().querySelector('footer')!;

beforeEach(async () => {
  await page.viewport(1280, 900);
});

describe('ContextBreakdown', () => {
  it('is 380 wide, raised and edged, its body padded 14 and 16', async () => {
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={REPORT}
        readAgo="3 min ago"
      />,
    );

    const frame = panel().element();
    expect(box(frame).width).toBe(380);
    expect(sameColor(styleOf(frame).backgroundColor, RAISED)).toBe(true);
    expect(sameColor(styleOf(frame).borderTopColor, EDGE)).toBe(true);
    expect(padding(frame.firstElementChild!)).toEqual([14, 16, 16, 16]);
  });

  it('heads itself Context, with whose it is at the end', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);

    const head = panel().getByRole('heading', {name: 'Context'}).element();
    const who = panel().getByText('Claude Code on W3').element();
    expect(styleOf(head).fontSize).toBe('13px');
    expect(box(who).right).toBe(box(panel().element()).right - 1 - 16);
  });

  it('counts up its share, beside the tokens and the model', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);

    await expect.element(panel().getByText('54%')).toBeVisible();
    await expect
      .element(panel().getByText('538.4K of 1M tokens'))
      .toBeVisible();
    await expect.element(panel().getByText('claude-opus-5-5')).toBeVisible();
    expect(styleOf(panel().getByText('54%').element()).fontSize).toBe('22px');
  });

  it('fills a grid of 20 by 5 cells, 12 wide and 4 apart, one per percent', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);

    expect(cells()).toHaveLength(100);
    expect(cells().map(cell => cell.getAttribute('data-cell'))).toEqual([
      'gray',
      ...Array(53).fill('blue'),
      ...Array(3).fill('buffer'),
      ...Array(43).fill('free'),
    ]);
    const grid = box(cells()[0]!.parentElement!);
    expect([grid.width, grid.height]).toEqual([316, 76]);
    expect([box(cells()[0]!).width, box(cells()[0]!).height]).toEqual([12, 12]);
  });

  it('dims every other cell while the pointer is on a row', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);
    const dim = () =>
      cells().filter(cell => 'dim' in (cell as HTMLElement).dataset);
    expect(dim()).toHaveLength(0);

    await page
      .getByRole('list', {name: 'What fills it'})
      .getByText('Autocompact buffer')
      .hover();

    await expect.poll(() => dim().length).toBe(97);
    expect(
      cells()
        .filter(cell => !dim().includes(cell))
        .map(cell => cell.getAttribute('data-cell')),
    ).toEqual(['buffer', 'buffer', 'buffer']);

    await panel().getByRole('heading', {name: 'Context'}).hover();
    await expect.poll(() => dim().length).toBe(0);
  });

  it('lists its rows, 15 high and 6 apart: the used first, then the buffer and free space', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);

    const rows = page.getByRole('list', {name: 'What fills it'});
    await expect
      .poll(() =>
        rows
          .getByRole('listitem')
          .elements()
          .map(row => row.textContent),
      )
      .toEqual([
        'System prompt8.2K1%',
        'Messages530.2K53%',
        'Autocompact buffer33K3%',
        'Free space428.6K43%',
      ]);
    const [first, second] = rows.getByRole('listitem').elements();
    expect(box(first!).height).toBe(15);
    expect(box(second!).top - box(first!).bottom).toBe(6);
  });

  it('lists what is outside the window apart, and the agent’s details, the first group open', async () => {
    await render(<ContextBreakdown who="Claude Code on W3" report={REPORT} />);

    const outside = page.getByRole('region', {name: 'Outside the window'});
    await expect
      .element(outside.getByRole('heading'))
      .toHaveTextContent('Outside the window, loaded when used');
    await expect
      .poll(() => outside.getByRole('listitem').element().textContent)
      .toBe('MCP tools6.7K1%');
    const details = page.getByRole('region', {name: 'Details'});
    await expect.element(details.getByText('tool_1')).toBeVisible();
    await expect
      .element(details.getByText(`tool_${DETAIL_ITEMS}`, {exact: true}))
      .toBeVisible();
    await expect
      .element(details.getByText(`tool_${DETAIL_ITEMS + 1}`))
      .not.toBeInTheDocument();
    await expect.element(details.getByText('+ 2 more')).toBeVisible();
    await expect
      .element(details.getByText('CLAUDE.md'))
      .not.toBeInTheDocument();

    await details.getByRole('button', {name: /Memory files/}).click();

    await expect.element(details.getByText('CLAUDE.md')).toBeVisible();
  });

  it('leaves out the sections an agent gives no data for', async () => {
    await render(
      <ContextBreakdown
        who="Codex on W2"
        report={{
          model: null,
          used: 12_000,
          size: 128_000,
          rows: [],
          details: [],
        }}
      />,
    );

    await expect.element(panel('Codex on W2').getByText('9%')).toBeVisible();
    await expect
      .element(page.getByRole('list', {name: 'What fills it'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('region', {name: 'Outside the window'}))
      .not.toBeInTheDocument();
    await expect
      .element(page.getByRole('region', {name: 'Details'}))
      .not.toBeInTheDocument();
  });

  it('says when it was read in its sunken footer, and reads it again on Refresh', async () => {
    const onRead = vi.fn<() => void>();
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={REPORT}
        readAgo="3 min ago"
        onRead={onRead}
      />,
    );

    await expect.element(panel().getByText('Read 3 min ago')).toBeVisible();
    expect(sameColor(styleOf(footer()).backgroundColor, SUNKEN)).toBe(true);
    expect(padding(footer())).toEqual([10, 16, 10, 16]);
    await panel().getByRole('button', {name: 'Refresh'}).click();

    expect(onRead).toHaveBeenCalledOnce();
  });

  it('shows the live total beside an old reading, Refresh in the accent', async () => {
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={REPORT}
        readAgo="2 h ago"
        stale
        live={{used: 610_000, size: 1_000_000}}
        onRead={() => {}}
      />,
    );

    await expect
      .element(panel().getByText('Read 2 h ago · 61% now'))
      .toBeVisible();
    const refresh = panel().getByRole('button', {name: 'Refresh'}).element();
    expect(sameColor(styleOf(refresh).color, ACCENT)).toBe(true);
  });

  it('turns its share orange from 85%', async () => {
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={{...REPORT, used: 870_000}}
      />,
    );

    const share = panel().getByText('87%');
    await expect.element(share).toBeVisible();
    await expect
      .poll(() => sameColor(styleOf(share.element()).color, NEEDS_YOU))
      .toBe(true);
  });

  it('waits for the turn to end while reading: all its cells filled and no rows or action', async () => {
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={REPORT}
        reading
        onRead={() => {}}
      />,
    );

    await expect
      .element(panel().getByText('Reading, once this turn ends…'))
      .toBeVisible();
    expect(cells()).toHaveLength(100);
    expect(
      cells().every(cell => cell.getAttribute('data-cell') === 'reading'),
    ).toBe(true);
    await expect
      .element(page.getByRole('list', {name: 'What fills it'}))
      .not.toBeInTheDocument();
    await expect.element(panel().getByRole('button')).not.toBeInTheDocument();
  });

  it('offers to read a context never read, beside its live total and bar', async () => {
    const onRead = vi.fn<() => void>();
    await render(
      <ContextBreakdown
        who="Chat 3"
        report={null}
        live={{used: 19_334, size: 1_000_000}}
        onRead={onRead}
      />,
    );

    await expect.element(panel('Chat 3').getByText('2%')).toBeVisible();
    await expect
      .element(panel('Chat 3').getByText('19.3K of 1M tokens'))
      .toBeVisible();
    expect(document.querySelector('[data-bar]')).not.toBeNull();
    await expect
      .element(
        panel('Chat 3').getByText(/^This is its total from the last turn/),
      )
      .toBeVisible();
    await expect
      .element(panel('Chat 3').getByText('Not read yet'))
      .toBeVisible();
    const read = panel('Chat 3').getByRole('button', {name: 'Read context'});
    expect(sameColor(styleOf(read.element()).color, ACCENT)).toBe(true);
    await read.click();

    expect(onRead).toHaveBeenCalledOnce();
  });

  it('says so when the agent doesn’t tell what fills its context, with no way to read it', async () => {
    await render(
      <ContextBreakdown
        who="Codex on W2"
        report={null}
        totalOnly
        live={{used: 12_000, size: 128_000}}
        onRead={() => {}}
      />,
    );

    const region = panel('Codex on W2');
    await expect
      .element(
        region.getByText(
          'This agent doesn’t say what fills its context. Its total comes with every turn.',
        ),
      )
      .toBeVisible();
    await expect
      .element(region.getByText('Live from its last turn'))
      .toBeVisible();
    await expect.element(region.getByRole('button')).not.toBeInTheDocument();
  });

  it('never grows past the window: its body scrolls and its footer stays in view', async () => {
    await page.viewport(1280, 500);
    const many: ContextReportView = {
      ...REPORT,
      details: Array.from({length: 30}, (_, i) => ({
        name: `Group ${i + 1}`,
        items: [{name: 'item', tokens: 10, from: null}],
      })),
    };
    await render(
      <ContextBreakdown
        who="Claude Code on W3"
        report={many}
        readAgo="3 min ago"
        onRead={() => {}}
      />,
    );

    const frame = panel().element();
    const body = frame.querySelector('[data-body]')!;
    expect(box(frame).height).toBeLessThanOrEqual(500 - 64);
    expect(body.scrollHeight).toBeGreaterThan(body.clientHeight);
    expect(box(footer()).bottom).toBeLessThanOrEqual(box(frame).bottom);
    await expect
      .element(panel().getByRole('button', {name: 'Refresh'}))
      .toBeVisible();
  });
});
