import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {ApprovedBanner} from './ApprovedBanner';

// The design's values: the band and line of the cancelled banner, and
// status/approved, which stays indigo.
const BAND = '#0a0a0b';
const LINE = '#141517';
const FAINT = '#5a5b61';
const FG_SOFT = '#c6c7cc';
const APPROVED = '#6b76db';

const banner = () => page.getByRole('region', {name: 'Approved'});

describe('ApprovedBanner', () => {
  it('says when it was approved, that its folders are gone and its branches stay, with nothing to press', async () => {
    await render(<ApprovedBanner ago="2 hours" />);

    await expect
      .element(banner())
      .toHaveTextContent(
        'Approved 2 hours ago.Its folders are gone; its branches stay.',
      );
    expect(banner().element().querySelectorAll('button')).toHaveLength(0);
  });

  it('is 36 high on the band over a faint line, its mark indigo, when in body text and the rest faint', async () => {
    await render(
      <div style={{width: 900}}>
        <ApprovedBanner ago="2 hours" />
      </div>,
    );

    const look = styleOf(banner().element());
    expect(banner().element().getBoundingClientRect().height).toBe(36);
    expect(look.backgroundColor).toBe(rgb(BAND));
    expect(look.borderBottomColor).toBe(rgb(LINE));
    expect(look.paddingLeft).toBe('20px');
    expect(styleOf(banner().element().querySelector('svg')!).color).toBe(
      rgb(APPROVED),
    );
    expect(
      styleOf(page.getByText('Approved 2 hours ago.').element()).color,
    ).toBe(rgb(FG_SOFT));
    expect(
      styleOf(
        page.getByText('Its folders are gone; its branches stay.').element(),
      ).color,
    ).toBe(rgb(FAINT));
  });

  it('takes the sides of the page under it', async () => {
    await render(<ApprovedBanner ago="2 hours" className="px-48" />);

    expect(styleOf(banner().element()).paddingLeft).toBe('48px');
  });
});
