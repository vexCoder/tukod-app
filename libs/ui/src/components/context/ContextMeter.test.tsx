import {type ReactNode, useState} from 'react';
import {beforeEach, describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {box} from '../../test-layout';
import {sameColor, styleOf} from '../../test-utils';
import type {Segment} from './context';
import {
  ContextBar,
  ContextChip,
  ContextFigure,
  ContextMeter,
} from './ContextMeter';

// The design's colours and sizes (design/tukod.figcraft, Components — Context).
const CHIP_TRACK = '#1e1f23'; // bg/chip
const MUTED = '#8a8b91'; // text/muted
const PRIMARY = '#e6e6e8'; // text/primary
const FAINT = '#5a5b61'; // text/faint
const NEEDS_YOU = '#e5734f'; // status/needs-you
const BUFFER = '#2a2b30'; // border/strong
const BLUE = '#4c8df6'; // hue/blue

const segments = () => [
  ...document.querySelectorAll<HTMLElement>('[data-segment]'),
];
const colourOf = (el: Element) => styleOf(el).backgroundColor;

beforeEach(async () => {
  await page.viewport(1280, 800);
});

describe('ContextBar', () => {
  it('is 4 high and as wide as its place, its live total one muted segment on the chip’s track', async () => {
    await render(
      <div style={{width: 264}}>
        <ContextBar used={538_400} size={1_000_000} />
      </div>,
    );

    const bar = document.querySelector('[data-bar]')!;
    expect([box(bar).width, box(bar).height]).toEqual([264, 4]);
    expect(sameColor(colourOf(bar), CHIP_TRACK)).toBe(true);
    expect(segments()).toHaveLength(1);
    expect(sameColor(colourOf(segments()[0]!), MUTED)).toBe(true);
    expect(segments()[0]!.style.width).toBe('54%');
  });

  it('shows a read report’s rows in their colours, then the buffer, each at least 1 wide', async () => {
    const read: Segment[] = [
      {kind: 'used', colour: 'gray', share: 0.01},
      {kind: 'used', colour: 'blue', share: 53},
      {kind: 'buffer', share: 3.3},
    ];
    await render(
      <div style={{width: 264}}>
        <ContextBar used={538_400} size={1_000_000} segments={read} />
      </div>,
    );

    expect(segments().map(s => s.getAttribute('data-segment'))).toEqual([
      'gray',
      'blue',
      'buffer',
    ]);
    expect(box(segments()[0]!).width).toBe(1);
    expect(sameColor(colourOf(segments()[1]!), BLUE)).toBe(true);
    expect(sameColor(colourOf(segments()[2]!), BUFFER)).toBe(true);
  });

  it('turns into one orange segment from 85%, its rows set aside', async () => {
    await render(
      <div style={{width: 200}}>
        <ContextBar
          used={870_000}
          size={1_000_000}
          segments={[{kind: 'used', colour: 'blue', share: 87}]}
        />
      </div>,
    );

    expect(segments()).toHaveLength(1);
    expect(sameColor(colourOf(segments()[0]!), NEEDS_YOU)).toBe(true);
    expect(segments()[0]!.style.width).toBe('87%');
  });

  it('stays full once over the window', async () => {
    await render(<ContextBar used={1_200_000} size={1_000_000} />);

    expect(segments()[0]!.style.width).toBe('100%');
  });
});

describe('ContextFigure', () => {
  const figure = () => document.querySelector('[data-figure]')!;

  it('is Inter 12 in the text’s colour, or Inter 11 muted when quiet', async () => {
    const screen = await render(<ContextFigure used={54} size={100} />);
    expect(styleOf(figure()).fontSize).toBe('12px');
    expect(sameColor(styleOf(figure()).color, PRIMARY)).toBe(true);

    await screen.rerender(<ContextFigure used={54} size={100} quiet />);

    expect(styleOf(figure()).fontSize).toBe('11px');
    await expect
      .poll(() => sameColor(styleOf(figure()).color, MUTED))
      .toBe(true);
  });

  it('fades to orange from 85%', async () => {
    await render(<ContextFigure used={85} size={100} quiet />);

    await expect
      .poll(() => sameColor(styleOf(figure()).color, NEEDS_YOU))
      .toBe(true);
  });
});

describe('ContextMeter', () => {
  it('shows a 16 ring and the quiet figure 6 beside it, read out as the share in use', async () => {
    await render(<ContextMeter usage={{used: 538_400, size: 1_000_000}} />);

    const meter = page.getByRole('meter', {name: 'Context'});
    await expect.element(meter).toHaveAttribute('aria-valuenow', '54');
    await expect.element(meter).toHaveAttribute('aria-valuetext', '54% used');
    const ring = box(document.querySelector('[data-ring]')!);
    const figure = box(document.querySelector('[data-figure]')!);
    expect([ring.width, ring.height]).toEqual([16, 16]);
    expect(document.querySelectorAll('[data-lit]')).toHaveLength(9);
    expect(figure.left - ring.right).toBe(6);
    await expect.element(meter).toHaveTextContent('54%');
  });

  it('shows a faint gauge and a dash while nothing is known yet', async () => {
    await render(<ContextMeter usage={null} />);

    const meter = page.getByRole('meter', {name: 'Context'});
    await expect.element(meter).toHaveTextContent('—');
    await expect
      .element(meter)
      .toHaveAttribute('aria-valuetext', 'Not known yet');
    expect(sameColor(styleOf(meter.element()).color, FAINT)).toBe(true);
    expect(document.querySelector('[data-ring]')).toBeNull();
  });
});

describe('ContextChip', () => {
  /** A 360-wide header at the window's right edge, like the dock's. */
  function Dock({children}: {children: ReactNode}) {
    return (
      <div style={{display: 'flex', justifyContent: 'flex-end'}}>
        <header
          aria-label="Chat"
          style={{
            display: 'flex',
            alignItems: 'center',
            width: 360,
            height: 46,
            paddingRight: 44,
          }}
        >
          <span style={{flex: 1}} />
          {children}
        </header>
      </div>
    );
  }
  const header = () => page.getByRole('banner', {name: 'Chat'}).element();

  it('drops its breakdown 6 below its header, 12 in from its end, and closes it with Esc', async () => {
    await render(
      <Dock>
        <ContextChip
          usage={{used: 19_334, size: 1_000_000}}
          breakdown={
            <section aria-label="Breakdown" style={{width: 380, height: 200}} />
          }
        />
      </Dock>,
    );
    const chip = page.getByRole('button', {name: 'Context, 2% used'});

    await expect.element(chip).toHaveAttribute('aria-expanded', 'false');
    await chip.click();

    const breakdown = page.getByRole('region', {name: 'Breakdown'});
    await expect.element(breakdown).toBeVisible();
    await expect.element(chip).toHaveAttribute('aria-expanded', 'true');
    await expect
      .poll(() => box(breakdown.element()).top - box(header()).bottom)
      .toBe(6);
    expect(box(header()).right - box(breakdown.element()).right).toBe(12);

    await userEvent.keyboard('{Escape}');

    await expect.element(breakdown).not.toBeInTheDocument();
    await expect.element(chip).toHaveFocus();
  });

  it('opens even before anything is known', async () => {
    await render(
      <Dock>
        <ContextChip usage={null} breakdown={<p>Breakdown</p>} />
      </Dock>,
    );

    await page.getByRole('button', {name: 'Context, not known yet'}).click();

    await expect.element(page.getByText('Breakdown')).toBeVisible();
  });

  it('tells its owner when it opens and closes', async () => {
    const onOpenChange = vi.fn<(open: boolean) => void>();
    function Docked() {
      const [open, setOpen] = useState(false);
      return (
        <Dock>
          <ContextChip
            usage={{used: 19_334, size: 1_000_000}}
            open={open}
            onOpenChange={next => {
              onOpenChange(next);
              setOpen(next);
            }}
            breakdown={<p>Breakdown</p>}
          />
        </Dock>
      );
    }
    await render(<Docked />);

    await page.getByRole('button', {name: 'Context, 2% used'}).click();
    await expect.element(page.getByText('Breakdown')).toBeVisible();
    await page.getByRole('button', {name: 'Context, 2% used'}).click();

    expect(onOpenChange.mock.calls).toEqual([[true], [false]]);
  });
});
