import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Select} from './Select';

describe('Select', () => {
  it('shows what is picked, named by its label, and picks another from its list', async () => {
    const onChange = vi.fn<(value: string) => void>();
    function Kept() {
      const [value, setValue] = useState('w1');
      return (
        <Select
          label="Workflow"
          hint="Its board is copied from this workflow."
          options={[
            {value: 'w1', label: 'Default'},
            {value: 'w2', label: 'Bug fix'},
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
    const workflow = page.getByRole('combobox', {name: 'Workflow'});

    await expect.element(workflow).toHaveTextContent('Default');
    await workflow.click();
    await page.getByRole('option', {name: 'Bug fix'}).click();

    expect(onChange).toHaveBeenCalledWith('w2');
    await expect.element(workflow).toHaveTextContent('Bug fix');
  });
});
