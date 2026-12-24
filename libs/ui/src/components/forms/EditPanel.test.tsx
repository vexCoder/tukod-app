import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {rgb, styleOf} from '../../test-utils';
import {LabelPicker} from '../marks/LabelPicker';
import {EditPanel, TitleInput} from './EditPanel';

// The accent is Mono (design/tukod.figcraft, DS — Theme).
const ACCENT = '#e6e6e8';
const EDGE = '#1e1f23';
const FAILED = '#e5534b';

describe('EditPanel', () => {
  it('closes only a label list with Esc, keeping the edit open', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <EditPanel onConfirm={() => {}} onCancel={onCancel}>
        <LabelPicker
          labels={[{id: 't1', label: 'db'}]}
          value={[]}
          onValueChange={() => {}}
        />
      </EditPanel>,
    );

    await page.getByRole('button', {name: 'Add a label'}).click();
    await expect.element(page.getByRole('option', {name: 'db'})).toBeVisible();
    await userEvent.keyboard('{Escape}');

    await expect
      .element(page.getByRole('option', {name: 'db'}))
      .not.toBeInTheDocument();
    expect(onCancel).not.toHaveBeenCalled();
  });
});

describe('EditPanel', () => {
  it('saves its fields on Enter, gives up on Esc', async () => {
    const onConfirm = vi.fn<(title: string) => void>();
    const onCancel = vi.fn<() => void>();
    function Editing() {
      const [title, setTitle] = useState('Google auth');
      return (
        <EditPanel
          label="Edit the task"
          hint="Its agents read the change on their next turn"
          onConfirm={() => onConfirm(title)}
          onCancel={onCancel}
          confirmDisabled={title.trim() === ''}
        >
          <TitleInput label="Title" value={title} onValueChange={setTitle} />
        </EditPanel>
      );
    }
    await render(<Editing />);
    const title = page.getByRole('textbox', {name: 'Title'});

    expect(styleOf(title.element()).fontSize).toBe('22px');
    await title.fill('Google sign-in');
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard('{Escape}');

    expect(onConfirm).toHaveBeenCalledWith('Google sign-in');
    expect(onCancel).toHaveBeenCalledOnce();
    await title.fill('');
    await expect
      .element(page.getByRole('button', {name: 'Save'}))
      .toBeDisabled();
  });
});

describe('EditPanel’s refusal', () => {
  it('says why saving was refused, in red, between its fields and its actions', async () => {
    await render(
      <EditPanel
        label="Edit M2"
        error="The task has no milestone M2."
        onConfirm={() => {}}
        onCancel={() => {}}
      >
        <input aria-label="Title" />
      </EditPanel>,
    );
    const form = page.getByRole('form', {name: 'Edit M2'});

    const alert = form.getByRole('alert');
    await expect
      .element(alert)
      .toHaveTextContent('The task has no milestone M2.');
    expect(styleOf(alert.element()).color).toBe(rgb(FAILED));
    const title = form.getByRole('textbox', {name: 'Title'}).element();
    const save = form.getByRole('button', {name: 'Save'}).element();
    expect(alert.element().getBoundingClientRect().top).toBeGreaterThan(
      title.getBoundingClientRect().bottom,
    );
    expect(alert.element().getBoundingClientRect().bottom).toBeLessThan(
      save.getBoundingClientRect().top,
    );
  });

  it('says nothing while nothing was refused', async () => {
    await render(
      <EditPanel label="Edit M2" onConfirm={() => {}} onCancel={() => {}}>
        <input aria-label="Title" />
      </EditPanel>,
    );

    await expect
      .element(page.getByRole('form', {name: 'Edit M2'}))
      .toBeVisible();
    expect(page.getByRole('alert').elements()).toEqual([]);
  });
});

describe('TitleInput', () => {
  it('has a line under it, the accent drawn over it from the left while you type', async () => {
    await render(
      <TitleInput label="Title" value="" onValueChange={() => {}} />,
    );
    const title = page.getByRole('textbox', {name: 'Title'});
    const line = title
      .element()
      .parentElement?.querySelector('[data-focus-line]') as Element;

    expect(styleOf(title.element()).borderBottomColor).toBe(rgb(EDGE));
    expect(styleOf(line).backgroundColor).toBe(rgb(ACCENT));
    expect(styleOf(line).transformOrigin.startsWith('0px')).toBe(true);
    expect(styleOf(line).scale).toBe('0 1');
    await title.click();

    await expect.poll(() => styleOf(line).scale).toBe('1');
  });

  it('says why its title was refused, in red under it, its line red too', async () => {
    await render(
      <TitleInput
        label="Title"
        value=" "
        onValueChange={() => {}}
        error="A work item needs a title."
      />,
    );
    const title = page.getByRole('textbox', {name: 'Title'});

    await expect.element(title).toHaveAttribute('aria-invalid', 'true');
    await expect
      .element(title)
      .toHaveAccessibleDescription('A work item needs a title.');
    expect(styleOf(title.element()).borderBottomColor).toBe(rgb(FAILED));
    const alert = page.getByRole('alert');
    expect(styleOf(alert.element()).color).toBe(rgb(FAILED));
    expect(alert.element().getBoundingClientRect().top).toBeGreaterThanOrEqual(
      title.element().getBoundingClientRect().bottom,
    );
    await title.click();
    const line = title
      .element()
      .parentElement?.querySelector('[data-focus-line]') as Element;
    await new Promise(resolve => setTimeout(resolve, 200));
    expect(styleOf(line).scale).toBe('0 1');
  });
});
