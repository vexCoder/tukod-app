import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {StopBox} from './StopBox';

// The design's values (handover §6, The loop stop).
const RAISED = '#0d0d0f';
const NEEDS_YOU = '#e5734f';
const FG_SOFT = '#c6c7cc';
const FAINT = '#5a5b61';

const box = () => page.getByRole('region', {name: 'Not approved yet'});

describe('StopBox', () => {
  it('says what stopped and what happened, with the one way on and what it does', async () => {
    const onGo = vi.fn<() => void>();
    await render(
      <StopBox
        title="Not approved yet"
        goLabel="Approve anyway"
        note="Its branches stay."
        onGo={onGo}
      >
        Its folder still has 1 changed file.
      </StopBox>,
    );

    await expect
      .element(box())
      .toHaveTextContent(
        'Not approved yetIts folder still has 1 changed file.Approve anywayIts branches stay.',
      );
    expect(box().getByRole('button').elements()).toHaveLength(1);
    await box().getByRole('button', {name: 'Approve anyway'}).click();

    expect(onGo).toHaveBeenCalledOnce();
  });

  it('is raised with an orange edge, padded 12 14, its mark orange, what happened in body text, the note faint', async () => {
    await render(
      <StopBox
        title="Not approved yet"
        goLabel="Approve anyway"
        note="Its branches stay."
        onGo={() => {}}
      >
        Held in Review.
      </StopBox>,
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
    expect(styleOf(page.getByText('Its branches stay.').element()).color).toBe(
      rgb(FAINT),
    );
  });

  it('can’t be pressed while disabled', async () => {
    await render(
      <StopBox
        title="Not approved yet"
        goLabel="Approve anyway"
        disabled
        onGo={() => {}}
      >
        Held.
      </StopBox>,
    );

    await expect
      .element(page.getByRole('button', {name: 'Approve anyway'}))
      .toBeDisabled();
  });
});
