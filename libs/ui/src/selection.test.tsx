import {describe, expect, it} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';

const selected = () => getSelection()!.toString();

describe('selecting text', () => {
  it('leaves the interface out, and takes what is marked as content, but not the buttons in it', async () => {
    await render(
      <>
        <h2>Activity</h2>
        <div className="select-text">
          Sessions time out. <button type="button">Copy code</button>
        </div>
        <p role="alert">No such column.</p>
      </>,
    );

    await userEvent.keyboard('{Control>}a{/Control}');

    expect(selected()).toContain('Sessions time out.');
    expect(selected()).toContain('No such column.');
    expect(selected()).not.toContain('Activity');
    expect(selected()).not.toContain('Copy code');
  });

  it('selects nothing where there is only interface', async () => {
    await render(<h2>Activity</h2>);

    await userEvent.keyboard('{Control>}a{/Control}');
    expect(selected()).toBe('');
    await userEvent.dblClick(page.getByText('Activity'));

    expect(selected()).toBe('');
  });

  it('takes what is typed in a text box', async () => {
    await render(<input aria-label="Title" defaultValue="Google auth" />);
    const title = page.getByRole('textbox', {name: 'Title'});

    await title.click();
    await userEvent.keyboard('{Control>}a{/Control}');
    await userEvent.keyboard('Search');

    await expect.element(title).toHaveValue('Search');
    await userEvent.dblClick(title);
    const box = title.element() as HTMLInputElement;
    expect([box.selectionStart, box.selectionEnd]).toEqual([0, 6]);
  });
});
