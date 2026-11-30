import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {TagPicker} from '../marks/TagPicker';
import {EditPanel, TitleInput} from './EditPanel';

describe('EditPanel', () => {
  it('closes only a tag list with Esc, keeping the edit open', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <EditPanel onConfirm={() => {}} onCancel={onCancel}>
        <TagPicker
          tags={[{id: 't1', label: 'db'}]}
          value={[]}
          onValueChange={() => {}}
        />
      </EditPanel>,
    );

    await page.getByRole('button', {name: 'Add a tag'}).click();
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
