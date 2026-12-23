import {afterEach, describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../test-utils';
import ThoughtLine from './ThoughtLine';

afterEach(() => {
  delete document.documentElement.dataset['motion'];
});

const shimmer = () =>
  styleOf(page.getByText('Thinking…').element()).animationName;

describe('ThoughtLine', () => {
  it('shimmers with its time beside it, then settles into how long it took', async () => {
    document.documentElement.dataset['motion'] = 'full';
    const screen = await render(<ThoughtLine working took="4s" />);
    expect(shimmer()).toBe('shimmer');
    await expect.element(page.getByText('4s', {exact: true})).toBeVisible();

    await screen.rerender(<ThoughtLine working={false} took="1m 4s" />);

    await expect.element(page.getByText('Thought for 1m 4s')).toBeVisible();
    await expect.element(page.getByText('Thinking…')).not.toBeInTheDocument();
  });

  it('only says it thought when no one knows how long', async () => {
    await render(<ThoughtLine working={false} />);

    await expect
      .element(page.getByText('Thought', {exact: true}))
      .toBeVisible();
  });

  it('stays still under reduced motion', async () => {
    document.documentElement.dataset['motion'] = 'reduce';
    await render(<ThoughtLine working />);

    expect(shimmer()).toBe('none');
  });
});
