import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {EditorTabs} from './EditorBar';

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
