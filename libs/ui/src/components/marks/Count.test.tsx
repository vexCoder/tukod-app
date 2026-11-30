import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {Count, Flash} from './Count';

/** Shows a value, and changes it from a button. */
function Changing({
  start,
  next,
  show,
}: {
  start: number;
  next: number;
  show: (value: number) => React.ReactNode;
}) {
  const [value, setValue] = useState(start);
  return (
    <div>
      <button type="button" onClick={() => setValue(next)}>
        Change
      </button>
      {show(value)}
    </div>
  );
}

describe('Count', () => {
  it('starts at its value, and ticks to a new one', async () => {
    await render(
      <Changing start={3} next={12} show={v => <Count value={v} />} />,
    );
    const number = () => page.getByText(/^\d+$/).element().textContent;

    expect(number()).toBe('3');
    await page.getByRole('button', {name: 'Change'}).click();

    await expect.poll(number).not.toBe('3');
    await expect.poll(number).toBe('12');
  });
});

describe('Flash', () => {
  it('flashes once when its value changes, but not when it first shows', async () => {
    await render(
      <Changing
        start={1}
        next={2}
        show={v => (
          <Flash value={v}>
            <span>In progress</span>
          </Flash>
        )}
      />,
    );
    const flash = () => page.getByText('In progress').element().parentElement;

    expect(flash()?.hasAttribute('data-flashed')).toBe(false);
    expect(styleOf(flash() as Element).animationName).toBe('none');
    await page.getByRole('button', {name: 'Change'}).click();

    await expect.poll(() => flash()?.hasAttribute('data-flashed')).toBe(true);
    expect(styleOf(flash() as Element).animationName).toBe('flash');
  });
});
