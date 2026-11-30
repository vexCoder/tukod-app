import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {NameField} from './NameField';

const field = () => page.getByRole('textbox', {name: 'Name'});

describe('NameField', () => {
  it('saves the name typed when you press Enter, and shows it trimmed', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    await render(<NameField value="Review" onSave={onSave} />);

    await field().fill('  Code review ');
    await userEvent.keyboard('{Enter}');

    await expect.poll(() => onSave.mock.calls).toEqual([['  Code review ']]);
    await expect.element(field()).toHaveValue('Code review');
  });

  it('saves the name when you leave the field', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    await render(<NameField value="Review" onSave={onSave} />);

    await field().fill('Code review');
    await userEvent.tab();

    await expect.poll(() => onSave.mock.calls).toEqual([['Code review']]);
  });

  it('saves nothing when the name is the same but for spaces', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {});
    await render(<NameField value="Review" onSave={onSave} />);

    await field().fill(' Review ');
    await userEvent.keyboard('{Enter}');
    await userEvent.tab();

    expect(onSave).not.toHaveBeenCalled();
  });

  it('shows the refusal under the field, and keeps what you typed', async () => {
    const onSave = vi.fn<(name: string) => Promise<void>>(async () => {
      throw new Error('A column needs a name.');
    });
    await render(<NameField value="Review" onSave={onSave} />);

    await field().fill(' ');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByText('A column needs a name.'))
      .toBeVisible();
    await expect.element(field()).toHaveValue(' ');
  });

  it('clears the refusal once a name is saved', async () => {
    const onSave = vi
      .fn<(name: string) => Promise<void>>()
      .mockRejectedValueOnce(new Error('A column needs a name.'))
      .mockResolvedValue(undefined);
    await render(<NameField value="Review" onSave={onSave} />);

    await field().fill('');
    await userEvent.keyboard('{Enter}');
    await expect
      .element(page.getByText('A column needs a name.'))
      .toBeVisible();
    await field().fill('Checks');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByText('A column needs a name.'))
      .not.toBeInTheDocument();
    expect(onSave.mock.calls).toEqual([[''], ['Checks']]);
  });

  it('takes the focus when asked', async () => {
    await render(
      <NameField value="Review" onSave={async () => {}} autoFocus />,
    );

    await expect.element(field()).toHaveFocus();
  });
});
