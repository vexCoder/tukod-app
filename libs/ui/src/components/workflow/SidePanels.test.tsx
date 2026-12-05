import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {ProblemsPanel} from './SidePanels';

const RED = '#e5534b';
const ORANGE = '#e5734f';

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
