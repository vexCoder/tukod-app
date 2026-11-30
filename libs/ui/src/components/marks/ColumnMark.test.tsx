import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {COLUMN_COLORS, ColumnMark} from './ColumnMark';

// The design's colours (design/tukod.figcraft, Design system › Colours).
const HUE = {
  gray: '#8a8b91',
  red: '#e5534b',
  orange: '#e5734f',
  amber: '#e4b64b',
  green: '#4cb782',
  teal: '#2ba8a8',
  blue: '#4c8df6',
  indigo: '#6b76db',
  purple: '#a784e0',
  pink: '#d9579b',
};

describe('ColumnMark', () => {
  it('fills its 8px square with each column colour of the palette', async () => {
    await render(
      <div>
        {COLUMN_COLORS.map(color => (
          <ColumnMark key={color} color={color} />
        ))}
      </div>,
    );

    for (const color of COLUMN_COLORS) {
      const mark = page.getByRole('img', {name: color, exact: true});
      const style = styleOf(mark.element());
      expect(style.backgroundColor).toBe(rgb(HUE[color]));
      expect([style.width, style.height]).toEqual(['8px', '8px']);
    }
  });

  it('offers the backend’s ten names, gray first', () => {
    expect(COLUMN_COLORS).toEqual(Object.keys(HUE));
  });

  it('shows what it marks beside it, and is then only decoration', async () => {
    await render(<ColumnMark color="amber">In progress</ColumnMark>);

    await expect.element(page.getByText('In progress')).toBeInTheDocument();
    expect(page.getByRole('img').elements()).toEqual([]);
  });
});
