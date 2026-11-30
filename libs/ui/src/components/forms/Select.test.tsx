import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Select} from './Select';

const MUTED = '#8a8b91';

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

describe('Select, quiet', () => {
  it('is only what is picked, small and muted with a chevron, named by its label', async () => {
    const onChange = vi.fn<(value: string) => void>();
    function Kept() {
      const [value, setValue] = useState('all');
      return (
        <div data-testid="head">
          <Select
            quiet
            label="Sessions"
            options={[
              {value: 'all', label: 'All sessions'},
              {value: 's1', label: 'In progress · W3'},
            ]}
            value={value}
            onValueChange={next => {
              setValue(next);
              onChange(next);
            }}
          />
        </div>
      );
    }
    await render(<Kept />);
    const sessions = page.getByRole('combobox', {name: 'Sessions'});

    await expect.element(sessions).toHaveTextContent('All sessions');
    expect(page.getByText('Sessions', {exact: true}).elements()).toEqual([]);
    expect(styleOf(sessions.element()).fontSize).toBe('12px');
    expect(styleOf(sessions.element()).color).toBe(rgb(MUTED));
    expect(styleOf(sessions.element()).borderBottomWidth).toBe('0px');
    expect(sessions.element().querySelector('svg')).not.toBeNull();
    await sessions.click();
    await page.getByRole('option', {name: 'In progress · W3'}).click();

    expect(onChange).toHaveBeenCalledWith('s1');
    await expect.element(sessions).toHaveTextContent('In progress · W3');
  });
});
