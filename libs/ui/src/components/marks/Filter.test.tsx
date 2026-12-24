import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {slowFrames} from '../../test-utils';
import {Filter, type FilterOption} from './Filter';

const LABELS: FilterOption[] = [
  {value: 't1', label: 'api', count: 2},
  {value: 't2', label: 'auth', count: 1},
  {value: 't3', label: 'db', count: 2},
];

/** A filter that keeps what it is told, and reports each change. */
function Kept({
  start = [],
  onChange,
}: {
  start?: string[];
  onChange: (value: string[]) => void;
}) {
  const [value, setValue] = useState(start);
  return (
    <Filter
      label="Labels"
      options={LABELS}
      value={value}
      onValueChange={next => {
        setValue(next);
        onChange(next);
      }}
    />
  );
}

/** The chip, named by what it filters and the values picked. */
const chip = () => page.getByRole('button', {name: /^Labels/});

describe('Filter', () => {
  it('shows what it filters by, then the values picked', async () => {
    await render(<Kept start={['t1', 't2']} onChange={() => {}} />);

    await expect.element(chip()).toHaveTextContent('Labelsapiauth');
  });

  it('opens a list of the values with their counts, to tick and untick', async () => {
    const onChange = vi.fn<(value: string[]) => void>();
    await render(<Kept start={['t1']} onChange={onChange} />);

    await chip().click();
    const options = page.getByRole('option');
    await expect.element(options.first()).toBeVisible();
    expect(options.elements().map(o => o.textContent)).toEqual([
      'api2',
      'auth1',
      'db2',
    ]);
    await page.getByRole('option', {name: 'db'}).click();
    await page.getByRole('option', {name: 'api'}).click();

    expect(onChange.mock.calls).toEqual([[['t1', 't3']], [['t3']]]);
  });

  it('searches the values as you type', async () => {
    await render(<Kept onChange={() => {}} />);

    await chip().click();
    await page.getByRole('combobox', {name: 'Filter labels'}).fill('au');

    await expect
      .poll(() =>
        page
          .getByRole('option')
          .elements()
          .map(o => o.textContent),
      )
      .toEqual(['auth1']);
  });

  it('clears every value at once', async () => {
    const onChange = vi.fn<(value: string[]) => void>();
    await render(<Kept start={['t1', 't2']} onChange={onChange} />);

    await chip().click();
    await page.getByRole('button', {name: 'Clear filter'}).click();

    expect(onChange).toHaveBeenLastCalledWith([]);
    await expect.element(chip()).toHaveTextContent('Labels');
  });

  it('gives focus back to the chip when it closes', async () => {
    await render(<Kept onChange={() => {}} />);

    await chip().click();
    await expect
      .element(page.getByRole('combobox', {name: 'Filter labels'}))
      .toHaveFocus();
    await userEvent.keyboard('{Escape}');

    await expect.element(chip()).toHaveFocus();
  });

  it('gives focus back to the chip on a busy machine too, when its frames are slow', async () => {
    await render(<Kept onChange={() => {}} />);
    const stop = slowFrames(20);
    try {
      await chip().click();
      await expect
        .element(page.getByRole('combobox', {name: 'Filter labels'}))
        .toHaveFocus();
      await userEvent.keyboard('{Escape}');

      await expect
        .element(page.getByRole('combobox', {name: 'Filter labels'}))
        .not.toBeInTheDocument();
      await expect.element(chip()).toHaveFocus();
    } finally {
      stop();
    }
  });
});
