import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Checkbox, RadioOptions} from './Choice';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

describe('Checkbox', () => {
  it('ticks and unticks from its text, the accent while ticked', async () => {
    const onChange = vi.fn<(checked: boolean) => void>();
    function Kept() {
      const [checked, setChecked] = useState(false);
      return (
        <Checkbox
          checked={checked}
          onCheckedChange={next => {
            setChecked(next);
            onChange(next);
          }}
        >
          GitHub
        </Checkbox>
      );
    }
    await render(<Kept />);
    const box = page.getByRole('checkbox', {name: 'GitHub'});

    await page.getByText('GitHub').click();
    await expect.element(box).toBeChecked();
    expect(styleOf(box.element()).backgroundColor).toBe(rgb(ACCENT));
    await userEvent.keyboard(' ');

    expect(onChange.mock.calls).toEqual([[true], [false]]);
  });
});

describe('RadioOptions', () => {
  it('picks one of its options', async () => {
    const onChange = vi.fn<(value: string) => void>();
    function Kept() {
      const [value, setValue] = useState('1');
      return (
        <RadioOptions
          label="Which provider?"
          options={[
            {value: '1', label: 'Google'},
            {value: '2', label: 'GitHub'},
          ]}
          value={value}
          onValueChange={next => {
            setValue(next);
            onChange(next);
          }}
        />
      );
    }
    await render(<Kept />);

    await expect
      .element(page.getByRole('radio', {name: 'Google'}))
      .toBeChecked();
    await page.getByText('GitHub').click();

    expect(onChange).toHaveBeenCalledWith('2');
    await expect
      .element(page.getByRole('radiogroup', {name: 'Which provider?'}))
      .toBeInTheDocument();
  });
});
