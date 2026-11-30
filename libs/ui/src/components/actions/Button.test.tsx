import {describe, expect, it, vi} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {Button} from './Button';
import {styleOf} from '../../test-utils';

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

  it('is the Mono accent with near-black words when it is the main one, darkening while hovered', async () => {
    await render(<Button kind="primary">Add project</Button>);
    const add = page.getByRole('button', {name: 'Add project'});

    expect(styleOf(add.element()).backgroundColor).toBe('rgb(230, 230, 232)');
    expect(styleOf(add.element()).color).toBe('rgb(5, 5, 5)');
    await add.hover();

    await expect
      .poll(() => styleOf(add.element()).backgroundImage)
      .toContain('rgba(0, 0, 0, 0.1)');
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

  it('sparks from where it is pressed when it is the main action, and only then', async () => {
    await render(
      <div className="flex gap-40 p-40">
        <Button kind="primary">Add project</Button>
        <Button>Cancel</Button>
      </div>,
    );
    const add = page.getByRole('button', {name: 'Add project'});
    const spark = add
      .element()
      .querySelector<HTMLCanvasElement>('canvas[data-click-spark]');
    /** Whether anything is drawn on the spark's canvas now. */
    const drawn = () => {
      const context = spark!.getContext('2d')!;
      const {data} = context.getImageData(0, 0, spark!.width, spark!.height);
      return data.some((value, at) => at % 4 === 3 && value > 0);
    };

    expect(spark).not.toBeNull();
    expect(spark!.getAttribute('aria-hidden')).toBe('true');
    expect(
      page
        .getByRole('button', {name: 'Cancel'})
        .element()
        .querySelector('canvas'),
    ).toBeNull();
    await add.click();

    await expect.poll(drawn).toBe(true);
    // They fade out once they have flown.
    await expect.poll(drawn, {timeout: 2000}).toBe(false);
  });
});

describe('Button', () => {
  it('keeps its label while its action runs, a spinner fading in after a beat', async () => {
    let finish = () => {};
    await render(
      <Button
        onClick={() =>
          new Promise<void>(resolve => {
            finish = resolve;
          })
        }
      >
        Save
      </Button>,
    );
    const save = page.getByRole('button', {name: 'Save'});
    const spinner = () => save.element().querySelector('svg.animate-spin');

    expect(styleOf(spinner() as Element).display).toBe('none');
    await save.click();

    await expect.element(save).toHaveAttribute('data-pending');
    expect(styleOf(spinner() as Element).display).not.toBe('none');
    expect(styleOf(spinner() as Element).animationDelay).toContain('0.3s');
    finish();
    await expect.element(save).not.toHaveAttribute('data-pending');
  });
});
