import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {EditorTabs, FollowPicker} from './EditorBar';

const TEXT = '#e6e6e8';
const MUTED = '#8a8b91';

describe('EditorTabs', () => {
  it('picks one of Canvas · Columns · Agents, the picked one bright', async () => {
    const onValueChange = vi.fn<(value: string) => void>();
    function Tabs() {
      const [value, setValue] = useState<'canvas' | 'columns' | 'agents'>(
        'canvas',
      );
      return (
        <EditorTabs
          tabs={[
            {value: 'canvas', label: 'Canvas'},
            {value: 'columns', label: 'Columns'},
            {value: 'agents', label: 'Agents'},
          ]}
          value={value}
          onValueChange={next => {
            setValue(next);
            onValueChange(next);
          }}
        />
      );
    }
    await render(<Tabs />);
    const tab = (name: string) => page.getByRole('radio', {name});

    expect(styleOf(tab('Canvas').element()).color).toBe(rgb(TEXT));
    expect(styleOf(tab('Agents').element()).color).toBe(rgb(MUTED));
    expect(styleOf(tab('Agents').element()).fontSize).toBe('12px');
    await tab('Columns').click();

    expect(onValueChange.mock.calls).toEqual([['columns']]);
    await expect
      .poll(() => styleOf(tab('Columns').element()).color)
      .toBe(rgb(TEXT));
  });
});

describe('FollowPicker', () => {
  const items = [
    {number: 1, title: 'Sign in with Google'},
    {number: 2, title: 'Users table'},
  ];

  it('says which work item it follows, and follows another picked', async () => {
    const onValueChange = vi.fn<(number: number | null) => void>();
    await render(
      <FollowPicker items={items} value={2} onValueChange={onValueChange} />,
    );
    const picker = page.getByRole('combobox', {name: 'Follow a work item'});

    await expect.element(picker).toHaveTextContent('FollowingW2Users table');
    await picker.click();
    await page.getByRole('option', {name: 'W1 Sign in with Google'}).click();

    expect(onValueChange.mock.calls).toEqual([[1]]);
  });

  it('asks to follow one while none is, and stops following', async () => {
    const onValueChange = vi.fn<(number: number | null) => void>();
    const screen = await render(
      <FollowPicker items={items} value={null} onValueChange={onValueChange} />,
    );
    const picker = page.getByRole('combobox', {name: 'Follow a work item'});
    await expect.element(picker).toHaveTextContent('Follow a work item');

    await screen.rerender(
      <FollowPicker items={items} value={1} onValueChange={onValueChange} />,
    );
    await picker.click();
    await page.getByRole('option', {name: 'Follow nothing'}).click();

    expect(onValueChange.mock.calls).toEqual([[null]]);
  });
});
