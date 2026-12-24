import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {slowFrames} from '../../test-utils';
import {LabelPicker} from './LabelPicker';

describe('LabelPicker', () => {
  function Picked() {
    const [value, setValue] = useState<string[]>([]);
    return (
      <LabelPicker
        labels={[
          {id: 't1', label: 'auth'},
          {id: 't2', label: 'db'},
        ]}
        value={value}
        onValueChange={setValue}
      />
    );
  }
  const plus = () => page.getByRole('button', {name: 'Add a label'});
  const find = () => page.getByRole('combobox', {name: 'Find a label'});

  /** Opens the list from its +, then closes it with Escape. */
  async function openAndEscape() {
    await plus().click();
    await expect.element(find()).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect.element(find()).not.toBeInTheDocument();
  }

  it('gives focus back to its + when the list closes', async () => {
    await render(<Picked />);

    await openAndEscape();

    await expect.element(plus()).toHaveFocus();
  });

  it('gives focus back to its + on a busy machine too, when its frames are slow', async () => {
    await render(<Picked />);
    const stop = slowFrames(20);
    try {
      await openAndEscape();

      await expect.element(plus()).toHaveFocus();
    } finally {
      stop();
    }
  });
});

describe('LabelPicker', () => {
  it('takes labels off with their ×, and adds them from its +', async () => {
    const onChange = vi.fn<(value: string[]) => void>();
    function Kept() {
      const [value, setValue] = useState(['t1']);
      return (
        <LabelPicker
          labels={[
            {id: 't1', label: 'db'},
            {id: 't2', label: 'api'},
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

    await page.getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'api'}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Remove db'}).click();

    expect(onChange.mock.calls).toEqual([[['t1', 't2']], [['t2']]]);
  });
});
