import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Stepper} from './Stepper';

/** Code size from 11 to 20, keeping each change. */
function Kept({
  first,
  onChange,
}: {
  first: number;
  onChange: (value: number) => void;
}) {
  const [value, setValue] = useState(first);
  return (
    <Stepper
      label="Code size"
      value={value}
      min={11}
      max={20}
      onValueChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

const size = () => page.getByRole('group', {name: 'Code size'});
const smaller = () => size().getByRole('button', {name: 'Smaller'});
const larger = () => size().getByRole('button', {name: 'Larger'});

describe('Stepper', () => {
  it('goes one up or down at a press, and by ↑ and ↓', async () => {
    const onChange = vi.fn<(value: number) => void>();
    await render(<Kept first={14} onChange={onChange} />);

    await larger().click();
    await smaller().click();
    await smaller().click();
    await userEvent.keyboard('{ArrowUp}{ArrowUp}{ArrowDown}');

    expect(onChange.mock.calls.map(([v]) => v)).toEqual([
      15, 14, 13, 14, 15, 14,
    ]);
    await expect.element(size().getByRole('status')).toHaveTextContent('14');
    await expect.element(larger()).toHaveAttribute('title', 'Larger');
  });

  it('stops at either end', async () => {
    const onChange = vi.fn<(value: number) => void>();
    await render(<Kept first={19} onChange={onChange} />);

    await larger().click();
    await expect.element(larger()).toBeDisabled();
    await smaller().click();
    await expect.element(larger()).toBeEnabled();

    expect(onChange.mock.calls).toEqual([[20], [19]]);
  });
});
