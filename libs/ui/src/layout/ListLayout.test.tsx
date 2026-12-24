import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Area, box, byText, padding} from '../test-layout';
import {styleOf} from '../test-utils';
import {ListLayout} from './ListLayout';

// The measurements are the design's (design/tukod.figcraft, Screens).

describe('ListLayout', () => {
  it('lays its rows edge to edge, 6 above the first and 20 below the last', async () => {
    await render(
      <Area>
        <ListLayout>
          <p>Google auth</p>
          <p>Board</p>
        </ListLayout>
      </Area>,
    );

    const rows = byText('Google auth').parentElement!;
    expect(padding(rows)).toEqual([6, 0, 20, 0]);
    expect(box(byText('Google auth')).width).toBe(800);
  });

  it('shows its empty state instead of the rows, at the page’s padding', async () => {
    await render(
      <Area>
        <ListLayout empty={<p>No labels yet</p>}>
          <p>Google auth</p>
        </ListLayout>
      </Area>,
    );

    await expect.element(page.getByText('No labels yet')).toBeVisible();
    await expect.element(page.getByText('Google auth')).not.toBeInTheDocument();
    expect(padding(byText('No labels yet').parentElement!)).toEqual([
      28, 48, 40, 48,
    ]);
  });

  it('fades its empty state out as the first row comes', async () => {
    function Labels() {
      const [labels, setLabels] = useState<string[]>([]);
      return (
        <>
          <button type="button" onClick={() => setLabels(['auth'])}>
            Add
          </button>
          <ListLayout empty={labels.length === 0 && <p>No labels yet</p>}>
            {labels.map(label => (
              <p key={label}>{label}</p>
            ))}
          </ListLayout>
        </>
      );
    }
    /** The empty state's opacity, frame by frame, until it is gone. */
    function watchItLeave(): Promise<number[]> {
      const seen: number[] = [];
      return new Promise(resolve => {
        const frame = () => {
          const empty = [...document.querySelectorAll('p')].find(
            p => p.textContent === 'No labels yet',
          );
          if (!empty) return resolve(seen);
          seen.push(
            Number(styleOf(empty.parentElement!.parentElement!).opacity),
          );
          requestAnimationFrame(frame);
        };
        frame();
      });
    }
    await render(<Labels />);
    const leaving = watchItLeave();

    await page.getByRole('button', {name: 'Add'}).click();

    const seen = await leaving;
    expect(seen.some(opacity => opacity > 0 && opacity < 1)).toBe(true);
    await expect.element(page.getByText('auth')).toBeVisible();
    await expect
      .element(page.getByText('No labels yet'))
      .not.toBeInTheDocument();
  });

  it('says what the screen couldn’t do over the rows, at the rows’ padding', async () => {
    await render(
      <Area>
        <ListLayout notice={['The label is in use', 'The label is gone']}>
          <p>Google auth</p>
        </ListLayout>
      </Area>,
    );

    const notice = page.getByRole('alert');
    await expect
      .element(notice)
      .toHaveTextContent('The label is in useThe label is gone');
    expect(padding(notice.element())).toEqual([8, 20, 8, 20]);
    expect(box(notice.element()).bottom <= box(byText('Google auth')).top).toBe(
      true,
    );
  });

  it('says it over the empty state too', async () => {
    await render(
      <ListLayout
        notice="The labels didn’t load"
        empty={<p>No labels yet</p>}
      />,
    );

    await expect
      .element(page.getByRole('alert'))
      .toHaveTextContent('The labels didn’t load');
  });
});
