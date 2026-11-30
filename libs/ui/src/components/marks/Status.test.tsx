import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Status} from './Status';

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

describe('Status', () => {
  it('names each status in a word, its icon in the status colour', async () => {
    const cases = [
      ['planning', 'Planning', '#8a8b91'],
      ['in_progress', 'In progress', HUE.amber],
      ['done', 'Done', HUE.green],
      ['approved', 'Approved', HUE.indigo],
      ['cancelled', 'Cancelled', '#5a5b61'],
      ['working', 'working', HUE.amber],
      ['waiting', 'waiting', HUE.orange],
      ['idle', 'idle', '#5a5b61'],
    ] as const;
    await render(
      <div>
        {cases.map(([status]) => (
          <Status key={status} status={status} />
        ))}
      </div>,
    );

    for (const [, word, color] of cases) {
      const status = page.getByText(word, {exact: true});
      const icon = status.element().querySelector('svg');
      expect(icon && styleOf(icon).color).toBe(rgb(color));
    }
  });

  it('spins while a chat is working, and only then', async () => {
    await render(
      <div>
        <Status status="working" />
        <Status status="waiting" />
      </div>,
    );

    const iconOf = (word: string) =>
      page.getByText(word, {exact: true}).element().querySelector('svg');
    expect(styleOf(iconOf('working') as Element).animationName).toBe('spin');
    expect(styleOf(iconOf('waiting') as Element).animationName).toBe('none');
  });

  it('is an image named by its status when only its icon shows', async () => {
    await render(<Status status="waiting" iconOnly />);

    await expect
      .element(page.getByRole('img', {name: 'waiting'}))
      .toBeInTheDocument();
    expect(page.getByText('waiting').elements()).toEqual([]);
  });
});

describe('Status, as only its icon', () => {
  it('swaps in the new status’s icon, coming in from small and faint', async () => {
    function Changing() {
      const [status, setStatus] = useState<'planning' | 'in_progress'>(
        'planning',
      );
      return (
        <div>
          <button type="button" onClick={() => setStatus('in_progress')}>
            Start
          </button>
          <Status status={status} iconOnly />
        </div>
      );
    }
    await render(<Changing />);
    const icon = () => document.querySelector('[data-status] svg')!;
    const before = icon();

    await page.getByRole('button', {name: 'Start'}).click();

    await expect.element(page.getByLabelText('In progress')).toBeVisible();
    expect(icon()).not.toBe(before);
    expect(styleOf(icon()).transitionProperty).toContain('opacity');
    expect(styleOf(icon()).transitionProperty).toContain('scale');
  });
});

describe('Status', () => {
  it('turns a working chat’s spinner slowly, once every two seconds', async () => {
    await render(<Status status="working" />);

    const icon = page.getByText('working').element().querySelector('svg');
    expect(icon && styleOf(icon).animationDuration).toBe('2s');
  });
});
