import {FolderGit2, FolderPlus} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Segmented} from './Segmented';

const HOVER = '#ffffff0f';

describe('Segmented', () => {
  function Kind({onChange}: {onChange: (value: string) => void}) {
    const [value, setValue] = useState<'repo' | 'new'>('repo');
    return (
      <Segmented
        label="Kind"
        hideLabel
        options={[
          {value: 'repo', label: 'Existing repo', icon: FolderGit2},
          {value: 'new', label: 'New project', icon: FolderPlus},
        ]}
        value={value}
        onValueChange={next => {
          setValue(next);
          onChange(next);
        }}
      />
    );
  }

  it('picks one of its options, lighting the picked one', async () => {
    const onChange = vi.fn<(value: string) => void>();
    await render(<Kind onChange={onChange} />);
    const repo = page.getByRole('radio', {name: 'Existing repo'});
    const fresh = page.getByRole('radio', {name: 'New project'});

    // The picked fill slides behind whichever option is picked.
    const fill = () =>
      repo
        .element()
        .parentElement?.querySelector(
          '[data-slot="segmented-control-indicator"]',
        ) as HTMLElement;
    const under = (option: Element) => {
      const a = fill().getBoundingClientRect();
      const b = option.getBoundingClientRect();
      return Math.abs(a.left - b.left) < 1 && Math.abs(a.width - b.width) < 1;
    };
    await expect.element(repo).toBeChecked();
    expect(styleOf(fill()).backgroundColor).toBe(rgb(HOVER));
    await expect.poll(() => under(repo.element())).toBe(true);
    await fresh.click();

    expect(onChange).toHaveBeenCalledWith('new');
    await expect.element(fresh).toBeChecked();
    await expect.element(repo).not.toBeChecked();
    // It slides there rather than jumping.
    expect(under(fresh.element())).toBe(false);
    await expect.poll(() => under(fresh.element())).toBe(true);
  });

  it('has an option that can’t be picked now, fainter and saying why', async () => {
    const onChange = vi.fn<(value: string) => void>();
    await render(
      <Segmented
        label="Where"
        options={[
          {value: 'to', label: 'Moved to', disabled: true, title: 'Not now'},
          {value: 'in', label: 'Is in'},
        ]}
        value="in"
        onValueChange={onChange}
      />,
    );
    const to = page.getByRole('radio', {name: 'Moved to'});

    await expect.element(to).toBeDisabled();
    await expect.element(to).toHaveAttribute('title', 'Not now');
    expect(styleOf(to.element()).opacity).toBe('0.4');
    await to.click({force: true});
    expect(onChange).not.toHaveBeenCalled();
  });

  it('is named by its label, shown above unless hidden', async () => {
    await render(
      <Segmented
        label="Type"
        mono
        options={[
          {value: 'feat', label: 'feat'},
          {value: 'fix', label: 'fix'},
        ]}
        value="feat"
        onValueChange={() => {}}
      />,
    );

    await expect
      .element(page.getByRole('radiogroup', {name: 'Type'}))
      .toBeInTheDocument();
    await expect.element(page.getByText('Type', {exact: true})).toBeVisible();
    const feat = page.getByRole('radio', {name: 'feat'}).element();
    expect(styleOf(feat).fontFamily).toContain('Iosevka');
  });
});
