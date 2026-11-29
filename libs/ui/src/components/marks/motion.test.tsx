import {CircleX, Terminal} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {Button} from '../actions/Button';
import {EventLine} from '../lists/EventLine';
import {Count, Flash} from './Count';
import {Status} from './Status';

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

describe('EventLine', () => {
  it('rolls a new event in over the old one', async () => {
    function Rolling() {
      const [failed, setFailed] = useState(false);
      return (
        <div>
          <button type="button" onClick={() => setFailed(true)}>
            Fail
          </button>
          {failed ? (
            <EventLine tone="failed" icon={CircleX} of="W1">
              Check failed
            </EventLine>
          ) : (
            <EventLine tone="working" icon={Terminal} of="W1">
              Ran pnpm test
            </EventLine>
          )}
        </div>
      );
    }
    await render(<Rolling />);

    await page.getByRole('button', {name: 'Fail'}).click();

    // Just after, the old one is still on its way out, above the new.
    expect(page.getByText('Ran pnpm test').elements()).toHaveLength(1);
    await expect.element(page.getByText('Check failed')).toBeVisible();
    await expect
      .element(page.getByText('Ran pnpm test'))
      .not.toBeInTheDocument();
  });
});

describe('Status', () => {
  it('turns a working chat’s spinner slowly, once every two seconds', async () => {
    await render(<Status status="working" />);

    const icon = page.getByText('working').element().querySelector('svg');
    expect(icon && styleOf(icon).animationDuration).toBe('2s');
  });
});

describe('Button', () => {
  it('keeps its label while its action runs, a spinner fading in after a beat', async () => {
    let finish = () => {};
    await render(
      <Button
        onClick={() =>
          new Promise<void>(resolve => {
            finish = resolve;
          })
        }
      >
        Save
      </Button>,
    );
    const save = page.getByRole('button', {name: 'Save'});
    const spinner = () => save.element().querySelector('svg.animate-spin');

    expect(styleOf(spinner() as Element).display).toBe('none');
    await save.click();

    await expect.element(save).toHaveAttribute('data-pending');
    expect(styleOf(spinner() as Element).display).not.toBe('none');
    expect(styleOf(spinner() as Element).animationDelay).toContain('0.3s');
    finish();
    await expect.element(save).not.toHaveAttribute('data-pending');
  });
});
