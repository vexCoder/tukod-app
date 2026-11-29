import {FolderGit2, FolderPlus} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {Checkbox, RadioOptions} from './Choice';
import {Segmented} from './Segmented';
import {Select} from './Select';
import {LockedField, TextField, type TextFieldProps} from './TextField';

const ACCENT = '#6b76db';
const EDGE = '#1e1f23';
const FAILED = '#e5534b';
const HOVER = '#ffffff0f';

/** A text field that keeps what is typed, and reports each change. */
function Typed(
  props: Omit<TextFieldProps, 'value' | 'onValueChange'> & {
    start?: string;
    onChange?: (value: string) => void;
  },
) {
  const {start = '', onChange, ...rest} = props;
  const [value, setValue] = useState(start);
  return (
    <TextField
      {...rest}
      value={value}
      onValueChange={next => {
        setValue(next);
        onChange?.(next);
      }}
    />
  );
}

describe('TextField', () => {
  it('is named by its label, described by its hint, and reports what is typed', async () => {
    const onChange = vi.fn<(value: string) => void>();
    await render(
      <Typed
        label="Goal"
        hint="Optional: what is true once it’s done."
        onChange={onChange}
      />,
    );
    const goal = page.getByRole('textbox', {name: 'Goal'});

    await goal.fill('Done');

    await expect.element(goal).toHaveValue('Done');
    await expect
      .element(goal)
      .toHaveAccessibleDescription('Optional: what is true once it’s done.');
    expect(onChange).toHaveBeenLastCalledWith('Done');
  });

  it('has a line under it, the accent drawn over it from the left while you type', async () => {
    await render(<Typed label="Name" />);
    const name = page.getByRole('textbox', {name: 'Name'});
    const line = name
      .element()
      .parentElement?.querySelector('[data-focus-line]') as Element;

    expect(styleOf(name.element()).borderBottomColor).toBe(rgb(EDGE));
    expect(styleOf(line).backgroundColor).toBe(rgb(ACCENT));
    expect(styleOf(line).transformOrigin.startsWith('0px')).toBe(true);
    expect(styleOf(line).scale).toBe('0 1');
    await name.click();

    await expect.poll(() => styleOf(line).scale).toBe('1');
  });

  it('says why its value was refused, in red, instead of its hint', async () => {
    await render(
      <Typed
        label="Folder"
        start="W:\Projects\notes"
        mono
        hint="The repo's folder"
        error="Not in a git repo"
      />,
    );
    const folder = page.getByRole('textbox', {name: 'Folder'});

    await expect.element(folder).toHaveAttribute('aria-invalid', 'true');
    await expect
      .element(folder)
      .toHaveAccessibleDescription('Not in a git repo');
    expect(styleOf(folder.element()).borderBottomColor).toBe(rgb(FAILED));
    expect(styleOf(page.getByText('Not in a git repo').element()).color).toBe(
      rgb(FAILED),
    );
    expect(page.getByText("The repo's folder").elements()).toEqual([]);
  });

  it('shows a path in mono, with its action beside it', async () => {
    await render(
      <Typed
        label="Folder"
        start="W:\Projects\ts\linkhq"
        mono
        action={<button type="button">Choose…</button>}
      />,
    );

    const folder = page.getByRole('textbox', {name: 'Folder'});
    expect(styleOf(folder.element()).fontFamily).toContain('Iosevka');
    await expect
      .element(page.getByRole('button', {name: 'Choose…'}))
      .toBeInTheDocument();
  });

  it('takes several lines when it is long text', async () => {
    await render(<Typed label="Description" multiline />);

    const description = page.getByRole('textbox', {name: 'Description'});
    expect(description.element().tagName).toBe('TEXTAREA');
  });
});

describe('LockedField', () => {
  it('shows its value, named by its label, and can’t be changed', async () => {
    await render(
      <LockedField
        label="Key"
        value="TUK"
        mono
        hint="Its tasks are named by it"
      />,
    );

    const key = page.getByRole('textbox', {name: 'Key'});
    await expect.element(key).toHaveValue('TUK');
    await expect.element(key).toHaveAttribute('readonly');
    await expect
      .element(key)
      .toHaveAccessibleDescription('Its tasks are named by it');
  });
});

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
    expect(under(repo.element())).toBe(true);
    await fresh.click();

    expect(onChange).toHaveBeenCalledWith('new');
    await expect.element(fresh).toBeChecked();
    await expect.element(repo).not.toBeChecked();
    // It slides there rather than jumping.
    expect(under(fresh.element())).toBe(false);
    await expect.poll(() => under(fresh.element())).toBe(true);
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
