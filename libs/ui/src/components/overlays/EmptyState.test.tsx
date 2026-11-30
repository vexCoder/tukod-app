import {ListChecks} from 'lucide-react';
import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {EmptyState} from './EmptyState';

describe('EmptyState', () => {
  it('says what is missing, the one way to start, and what to ask instead', async () => {
    await render(
      <EmptyState
        icon={ListChecks}
        title="No tasks yet"
        action={<button type="button">New task</button>}
        ask="Plan a task for signing in with Google."
      >
        A task is planned with Claude Code, then worked across its own board.
      </EmptyState>,
    );

    await expect
      .element(page.getByRole('heading', {name: 'No tasks yet'}))
      .toBeVisible();
    await expect
      .element(
        page.getByText(
          'A task is planned with Claude Code, then worked across its own board.',
        ),
      )
      .toBeVisible();
    await expect
      .element(page.getByRole('button', {name: 'New task'}))
      .toBeVisible();
    await expect
      .element(page.getByText('“Plan a task for signing in with Google.”'))
      .toBeVisible();
  });
});
