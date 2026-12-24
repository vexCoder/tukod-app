import {useState} from 'react';
import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {type PageTab, PageTabs} from './PageTabs';

const TABS: Array<PageTab<'scope' | 'questions'>> = [
  {value: 'scope', label: 'Scope', count: '3'},
  {value: 'questions', label: 'Questions', count: '1 open', waiting: true},
];

function Plan() {
  const [value, setValue] = useState<'scope' | 'questions'>('scope');
  return (
    <PageTabs
      label="The plan"
      tabs={TABS}
      value={value}
      onValueChange={setValue}
    >
      <p>{value} is open</p>
    </PageTabs>
  );
}

const tab = (name: string) =>
  page.getByRole('tab', {name: new RegExp(`^${name}`)});

describe('PageTabs', () => {
  it('shows the part picked, by click or arrow key', async () => {
    await render(<Plan />);
    await expect.element(page.getByText('scope is open')).toBeVisible();
    await expect.element(tab('Scope')).toHaveAttribute('aria-selected', 'true');

    await tab('Questions').click();
    await expect.element(page.getByText('questions is open')).toBeVisible();
    await expect
      .element(tab('Questions'))
      .toHaveAttribute('aria-selected', 'true');

    await userEvent.keyboard('{ArrowLeft}');
    await expect.element(page.getByText('scope is open')).toBeVisible();
  });

  it('says what each holds, in orange when it waits on the person', async () => {
    await render(<Plan />);

    expect(styleOf(page.getByText('3', {exact: true}).element()).color).toBe(
      rgb('#5a5b61'),
    );
    expect(styleOf(page.getByText('1 open').element()).color).toBe(
      rgb('#e5734f'),
    );
  });
});
