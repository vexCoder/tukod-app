import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {LoopStop} from './LoopStop';

// The design's values (handover §6, The loop stop).
const RAISED = '#0d0d0f';
const NEEDS_YOU = '#e5734f';
const FG_SOFT = '#c6c7cc';
const FAINT = '#5a5b61';

const box = () => page.getByRole('region', {name: 'Stopped after 5 rounds'});

describe('LoopStop', () => {
  it('says the loop stopped, what happened, and Keep going or Stop here, with what each does', async () => {
    await render(
      <LoopStop
        rounds={5}
        note="Keep going allows 5 more rounds."
        onKeepGoing={() => {}}
        onStopHere={() => {}}
      >
        Build was sent W3 5 times without you stepping in. Keep going?
      </LoopStop>,
    );

    await expect
      .element(box().getByRole('heading', {name: 'Stopped after 5 rounds'}))
      .toBeVisible();
    await expect
      .element(
        box().getByText(
          'Build was sent W3 5 times without you stepping in. Keep going?',
        ),
      )
      .toBeVisible();
    expect(
      box()
        .getByRole('button')
        .elements()
        .map(b => b.textContent),
    ).toEqual(['Keep going', 'Stop here']);
    await expect
      .element(box().getByText('Keep going allows 5 more rounds.'))
      .toBeVisible();
  });

  it('is raised with an orange edge, padded 12 14, its mark orange, what happened in body text, the note faint', async () => {
    await render(
      <LoopStop
        rounds={5}
        note="Stop here leaves it for you."
        onKeepGoing={() => {}}
        onStopHere={() => {}}
      >
        Held in Review.
      </LoopStop>,
    );

    const look = styleOf(box().element());
    expect(look.backgroundColor).toBe(rgb(RAISED));
    expect(look.borderTopColor).toBe(rgb(NEEDS_YOU));
    expect([look.paddingTop, look.paddingLeft]).toEqual(['12px', '14px']);
    expect(styleOf(box().element().querySelector('svg')!).color).toBe(
      rgb(NEEDS_YOU),
    );
    expect(styleOf(page.getByText('Held in Review.').element()).color).toBe(
      rgb(FG_SOFT),
    );
    expect(
      styleOf(page.getByText('Stop here leaves it for you.').element()).color,
    ).toBe(rgb(FAINT));
  });

  it('keeps going or stops on its buttons', async () => {
    const onKeepGoing = vi.fn<() => void>();
    const onStopHere = vi.fn<() => void>();
    await render(
      <LoopStop rounds={5} onKeepGoing={onKeepGoing} onStopHere={onStopHere}>
        Held.
      </LoopStop>,
    );

    await page.getByRole('button', {name: 'Keep going'}).click();
    await page.getByRole('button', {name: 'Stop here'}).click();

    expect(onKeepGoing).toHaveBeenCalledOnce();
    expect(onStopHere).toHaveBeenCalledOnce();
  });

  it('can’t be pressed while disabled', async () => {
    await render(
      <LoopStop
        rounds={5}
        disabled
        onKeepGoing={() => {}}
        onStopHere={() => {}}
      >
        Held.
      </LoopStop>,
    );

    await expect
      .element(page.getByRole('button', {name: 'Keep going'}))
      .toBeDisabled();
    await expect
      .element(page.getByRole('button', {name: 'Stop here'}))
      .toBeDisabled();
  });
});
