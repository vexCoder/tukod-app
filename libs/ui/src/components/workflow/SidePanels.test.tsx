import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {LoopRounds, ProblemsPanel, RunPanel} from './SidePanels';

const RED = '#e5534b';
const ORANGE = '#e5734f';
const AMBER = '#e4b64b';
const TEAL = '#2ba8a8';
const BLUE = '#4c8df6';
const FAINT = '#5a5b61';

describe('ProblemsPanel', () => {
  it('gives each problem a card with why and its fix, then what is fine', async () => {
    const onOpenColumns = vi.fn<() => void>();
    await render(
      <ProblemsPanel
        problems={[
          {
            title: 'No done column.',
            why: 'Mark a column "Done", so work items and the task can finish.',
            level: 'error',
            fix: {label: 'Open Columns', onFix: onOpenColumns},
          },
          {
            title: 'Refuse gives no reason.',
            why: 'Say why, so the person knows.',
            level: 'warning',
          },
        ]}
        fine={['Start and End are on the canvas']}
      />,
    );
    const panel = page.getByRole('complementary', {name: 'Problems'});

    await expect
      .element(panel.getByRole('heading', {level: 2}))
      .toHaveTextContent('Problems');
    await expect
      .element(panel)
      .toMatchTextContent(
        "Problems2Tasks can't run on this workflow until it's valid: Start stays off on their boards.",
      );
    const card = panel.getByRole('listitem', {name: 'No done column.'});
    await expect
      .element(card)
      .toHaveTextContent(
        'No done column.Mark a column "Done", so work items and the task can finish.Open Columns',
      );
    expect(styleOf(card.element().querySelector('svg')!).color).toBe(rgb(RED));
    const warning = panel.getByRole('listitem', {
      name: 'Refuse gives no reason.',
    });
    expect(styleOf(warning.element().querySelector('svg')!).color).toBe(
      rgb(ORANGE),
    );
    await card.getByRole('button', {name: 'Open Columns'}).click();
    expect(onOpenColumns).toHaveBeenCalledOnce();
    await expect
      .element(panel.getByRole('region', {name: 'Checked and fine'}))
      .toHaveTextContent('Checked and fineStart and End are on the canvas');
  });

  it('says tasks can run when nothing stops it', async () => {
    await render(
      <ProblemsPanel
        problems={[
          {title: 'Refuse gives no reason.', why: 'Say why.', level: 'warning'},
        ]}
        fine={[]}
      />,
    );

    await expect
      .element(page.getByRole('complementary', {name: 'Problems'}))
      .toMatchTextContent(/^Problems1Tasks can run on this workflow\./);
  });
});

describe('RunPanel', () => {
  it('heads a followed item’s run with its column, then each step marked by its kind, the one now in amber', async () => {
    await render(
      <RunPanel
        number="W2"
        title="Users table"
        column={{name: 'In progress', color: 'amber'}}
        note="One run of Default, for this item."
        steps={[
          {
            time: '14:02',
            kind: 'event',
            name: 'On item moved',
            detail: 'to In progress',
          },
          {
            time: '14:02',
            kind: 'condition',
            name: 'Column is',
            detail: 'moved to In progress',
          },
          {time: 'now', kind: 'now', name: 'Send', detail: 'to Build'},
        ]}
        next="Next: when Build finishes, On session finished → Move."
      />,
    );
    const panel = page.getByRole('complementary', {name: 'W2 Users table'});

    await expect
      .element(panel)
      .toMatchTextContent(
        /^W2 Users tableIn progressOne run of Default, for this item\./,
      );
    const steps = panel
      .getByRole('list', {name: 'Its run'})
      .getByRole('listitem');
    expect(steps.elements().map(e => e.textContent)).toEqual([
      '14:02On item movedto In progress',
      '14:02Column ismoved to In progress',
      'nowSendto Build',
    ]);
    const [first, second, now] = steps.elements();
    expect(
      styleOf(first!.querySelector('[aria-hidden] span')!).backgroundColor,
    ).toBe(rgb(TEAL));
    expect(
      styleOf(second!.querySelector('[aria-hidden] span')!).backgroundColor,
    ).toBe(rgb(BLUE));
    expect(styleOf(now!.querySelector('span')!).color).toBe(rgb(AMBER));
    expect(styleOf(now!.querySelector('svg')!).color).toBe(rgb(AMBER));
    await expect
      .element(panel)
      .toMatchTextContent(
        /Next: when Build finishes, On session finished → Move\.$/,
      );
  });
});

describe('LoopRounds', () => {
  it('lists each round, the last in orange', async () => {
    await render(
      <LoopRounds
        rounds={[
          {label: 'round 1', text: 'Build was sent W3'},
          {label: 'round 2', text: 'Build was sent W3 again'},
        ]}
      />,
    );
    const rounds = page
      .getByRole('list', {name: 'Rounds'})
      .getByRole('listitem');

    expect(rounds.elements().map(e => e.textContent)).toEqual([
      'round 1Build was sent W3',
      'round 2Build was sent W3 again',
    ]);
    expect(styleOf(rounds.first().element().querySelector('span')!).color).toBe(
      rgb(FAINT),
    );
    expect(styleOf(rounds.last().element().querySelector('span')!).color).toBe(
      rgb(ORANGE),
    );
  });
});
