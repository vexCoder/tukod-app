import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Button} from './Button';

describe('Button', () => {
  it('runs its action when pressed', async () => {
    const onClick = vi.fn<() => void>();
    await render(<Button onClick={onClick}>Add project</Button>);

    await page.getByRole('button', {name: 'Add project'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });

  it('shows the key that presses it, without adding it to its name', async () => {
    await render(
      <Button kind="primary" keyHint="Enter">
        Add project
      </Button>,
    );

    const button = page.getByRole('button', {name: 'Add project', exact: true});
    await expect.element(button).toHaveAttribute('aria-keyshortcuts', 'Enter');
    await expect.element(button).toHaveTextContent('Add projectEnter');
  });

  it('does nothing while disabled', async () => {
    const onClick = vi.fn<() => void>();
    await render(
      <Button disabled onClick={onClick}>
        Remove task
      </Button>,
    );

    const button = page.getByRole('button', {name: 'Remove task'});
    await expect.element(button).toBeDisabled();
    (button.element() as HTMLButtonElement).click();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('ignores presses while its action is still running', async () => {
    let finish = () => {};
    const onClick = vi.fn<() => Promise<void>>(
      () =>
        new Promise<void>(resolve => {
          finish = resolve;
        }),
    );
    await render(<Button onClick={onClick}>Save</Button>);
    const button = page.getByRole('button', {name: 'Save'});

    await button.click();
    await expect.element(button).toHaveAttribute('data-pending');
    (button.element() as HTMLButtonElement).click();
    expect(onClick).toHaveBeenCalledOnce();

    finish();
    await expect.element(button).not.toHaveAttribute('data-pending');
  });
});
