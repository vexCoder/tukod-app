import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {ColumnHead} from './ColumnHead';

describe('ColumnHead', () => {
  it('names the column, how many it holds, and who works it', async () => {
    await render(
      <div>
        <ColumnHead name="Todo" color="gray" count={2} worker={{kind: 'you'}} />
        <ColumnHead
          name="In progress"
          color="amber"
          count={1}
          worker={{kind: 'agent', name: 'Claude Code'}}
        />
      </div>,
    );

    await expect
      .element(page.getByRole('heading', {name: 'Todo, 2, Needs you'}))
      .toBeVisible();
    await expect
      .element(
        page.getByRole('heading', {
          name: 'In progress, 1, Claude Code works it',
        }),
      )
      .toBeVisible();
  });

  it('says only its name and count, with no icon, when nobody is known to work it', async () => {
    await render(<ColumnHead name="Done" color="green" count={3} />);

    const head = page.getByRole('heading', {name: 'Done, 3'});
    await expect.element(head).toBeVisible();
    expect(head.element().getAttribute('aria-label')).toBe('Done, 3');
    expect(head.element().querySelector('svg')).toBeNull();
  });
});
