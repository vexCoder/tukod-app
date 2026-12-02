import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {LockedField, TextField, type TextFieldProps} from './TextField';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';

const EDGE = '#1e1f23';

const FAILED = '#e5534b';

const SUNKEN = '#070708';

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

  it('can go without its caption, still named by its label for screen readers', async () => {
    await render(
      <div data-testid="field">
        <Typed
          label="What to fix"
          placeholder="What to fix"
          hideLabel
          multiline
        />
      </div>,
    );
    const answer = page.getByRole('textbox', {name: 'What to fix'});

    await expect.element(answer).toBeInTheDocument();
    // Nothing is drawn over the field: it starts at the top of its box.
    const box = page.getByTestId('field').element().getBoundingClientRect();
    expect(answer.element().getBoundingClientRect().top).toBe(box.top);
  });

  it('takes several lines when it is long text', async () => {
    await render(<Typed label="Description" multiline />);

    const description = page.getByRole('textbox', {name: 'Description'});
    expect(description.element().tagName).toBe('TEXTAREA');
  });

  it('sits in a sunken box with a border when boxed, with no line under it', async () => {
    await render(
      <Typed
        label="Role"
        multiline
        boxed
        hint="What Build is for, in its own words."
      />,
    );

    const role = page.getByRole('textbox', {name: 'Role'});
    const look = styleOf(role.element());
    expect(look.backgroundColor).toBe(rgb(SUNKEN));
    expect(look.borderTopWidth).toBe('1px');
    expect(look.borderTopColor).toBe(rgb(EDGE));
    expect(look.borderLeftWidth).toBe('1px');
    expect(look.paddingTop).toBe('10px');
    expect(look.paddingLeft).toBe('12px');
    expect(look.lineHeight).toBe('19.5px');
    expect(
      role.element().parentElement!.querySelector('[data-focus-line]'),
    ).toBeNull();
    await expect
      .element(role)
      .toHaveAccessibleDescription('What Build is for, in its own words.');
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
