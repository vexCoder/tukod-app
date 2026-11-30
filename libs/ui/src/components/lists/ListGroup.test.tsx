import {describe, expect, it} from 'vite-plus/test';
import {page} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {styleOf} from '../../test-utils';
import {ListGroup} from './ListGroup';
import {ListRow} from './ListRow';

describe('ListGroup', () => {
  it('opens and closes its rows from its band', async () => {
    await render(
      <ListGroup title="In progress" count={2}>
        <p>Google auth</p>
      </ListGroup>,
    );
    const band = page.getByRole('button', {name: 'In progress, 2'});

    await expect.element(band).toHaveAttribute('aria-expanded', 'true');
    await expect.element(page.getByText('Google auth')).toBeVisible();
    await band.click();

    await expect.element(band).toHaveAttribute('aria-expanded', 'false');
    await expect.element(page.getByText('Google auth')).not.toBeInTheDocument();
  });

  it('can start closed, with a note after its count', async () => {
    await render(
      <ListGroup title="Cancelled" count={1} defaultOpen={false} note="kept">
        <p>Old task</p>
      </ListGroup>,
    );

    await expect
      .element(page.getByRole('button', {name: 'Cancelled, 1, kept'}))
      .toHaveAttribute('aria-expanded', 'false');
    await expect.element(page.getByText('Old task')).not.toBeInTheDocument();
  });
});

describe('rows in a group', () => {
  it('line up past the band’s chevron, and stand at the edge outside one', async () => {
    await render(
      <div>
        <ListGroup title="In progress" count={1}>
          <ListRow id="TUK-12" title="Google auth" />
        </ListGroup>
        <ListRow id="TUK-9" title="Stop test runs" />
      </div>,
    );
    const row = (title: string) =>
      page.getByText(title).element().closest('[data-open], div.group')!;

    await expect.element(page.getByText('Google auth')).toBeVisible();
    expect(styleOf(row('Google auth')).paddingLeft).toBe('40px');
    expect(styleOf(row('Stop test runs')).paddingLeft).toBe('20px');
  });
});
