import {Tag} from 'lucide-react';
import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ListEditor} from './ListEditor';
import {LabelPicker} from '../marks/LabelPicker';

describe('ListEditor', () => {
  function Renaming({
    onConfirm,
    onCancel,
  }: {
    onConfirm: (name: string) => void;
    onCancel: () => void;
  }) {
    const [name, setName] = useState('google-auth');
    return (
      <ListEditor
        icon={Tag}
        hint="Its 1 work item keeps it, under the new name"
        confirmLabel="Rename"
        confirmDisabled={name.trim() === ''}
        onConfirm={() => onConfirm(name)}
        onCancel={onCancel}
      >
        <label>
          Name
          <input value={name} onChange={e => setName(e.target.value)} />
        </label>
      </ListEditor>
    );
  }

  it('saves on Enter, with what was typed', async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={() => {}} />);

    await page.getByRole('textbox', {name: 'Name'}).fill('google-oauth');
    await userEvent.keyboard('{Enter}');

    expect(onConfirm).toHaveBeenCalledWith('google-oauth');
    await expect
      .element(page.getByText('Its 1 work item keeps it, under the new name'))
      .toBeVisible();
  });

  it('gives up with Cancel or Esc, saving nothing', async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    const onCancel = vi.fn<() => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={onCancel} />);

    await page.getByRole('button', {name: 'Cancel'}).click();
    await page.getByRole('textbox', {name: 'Name'}).click();
    await userEvent.keyboard('{Escape}');

    await expect.poll(() => onCancel.mock.calls.length).toBe(2);
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('closes only a label list with Esc, then gives up with the next', async () => {
    const onCancel = vi.fn<() => void>();
    function Labelling() {
      const [labels, setLabels] = useState<string[]>([]);
      return (
        <ListEditor
          icon={Tag}
          confirmLabel="Save"
          onConfirm={() => {}}
          onCancel={onCancel}
        >
          <LabelPicker
            labels={[{id: 't1', label: 'db'}]}
            value={labels}
            onValueChange={setLabels}
          />
        </ListEditor>
      );
    }
    await render(<Labelling />);

    await page.getByRole('button', {name: 'Add a label'}).click();
    await expect.element(page.getByRole('option', {name: 'db'})).toBeVisible();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('option', {name: 'db'}))
      .not.toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
    await page.getByRole('button', {name: 'Add a label'}).click();
    await page.getByRole('option', {name: 'db'}).click();
    (page.getByRole('button', {name: 'Save'}).element() as HTMLElement).focus();
    await userEvent.keyboard('{Escape}');
    await expect.poll(() => onCancel.mock.calls.length).toBe(1);
  });

  it('sits its icon beside the first row of fields, the rest under it', async () => {
    await render(
      <ListEditor
        icon={Tag}
        confirmLabel="Save"
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <input aria-label="Label" className="h-27" />
        <input aria-label="Value" className="h-27" />
      </ListEditor>,
    );
    const icon = document.querySelector('form svg')!.getBoundingClientRect();
    const label = page
      .getByLabelText('Label')
      .element()
      .getBoundingClientRect();
    const value = page
      .getByLabelText('Value')
      .element()
      .getBoundingClientRect();

    expect(icon.bottom).toBeLessThanOrEqual(label.bottom);
    expect(icon.top).toBeGreaterThanOrEqual(label.top);
    expect(value.left).toBe(label.left);
    expect(value.top).toBeGreaterThan(label.bottom);
  });

  it("won't save while it is stopped", async () => {
    const onConfirm = vi.fn<(name: string) => void>();
    await render(<Renaming onConfirm={onConfirm} onCancel={() => {}} />);

    await page.getByRole('textbox', {name: 'Name'}).fill('');
    await userEvent.keyboard('{Enter}');

    await expect
      .element(page.getByRole('button', {name: 'Rename'}))
      .toBeDisabled();
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
