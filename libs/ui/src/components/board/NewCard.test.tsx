import {render} from 'vitest-browser-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {AddCard, NewCard, type NewCardValue} from './NewCard';

describe('AddCard and NewCard', () => {
  it('adds a work item with its title, line, milestone and tags', async () => {
    const onAdd = vi.fn<(card: NewCardValue) => void>();
    await render(
      <NewCard
        number={7}
        milestones={[{id: 'm1', label: 'Sessions survive a restart'}]}
        tags={[
          {id: 't1', label: 'auth'},
          {id: 't2', label: 'db'},
        ]}
        onAdd={onAdd}
        onCancel={() => {}}
      />,
    );
    const add = page.getByRole('button', {name: 'Add'});

    await expect.element(page.getByText('Becomes W7')).toBeVisible();
    await expect.element(add).toBeDisabled();
    await page
      .getByRole('textbox', {name: 'Title'})
      .fill(' Sign-out clears the keychain ');
    await page.getByRole('textbox', {name: 'Description'}).fill('One line');
    await page.getByRole('button', {name: 'Milestone: none'}).click();
    await page
      .getByRole('menuitemradio', {name: 'Sessions survive a restart'})
      .click();
    await page.getByRole('button', {name: 'Add a tag'}).click();
    await page.getByRole('option', {name: 'auth'}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('textbox', {name: 'Title'}).click();
    await userEvent.keyboard('{Enter}');

    expect(onAdd).toHaveBeenCalledWith({
      title: 'Sign-out clears the keychain',
      description: 'One line',
      milestoneId: 'm1',
      tagIds: ['t1'],
    });
  });

  it('gives up with Cancel or Esc', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <NewCard
        number={7}
        milestones={[]}
        tags={[]}
        onAdd={() => {}}
        onCancel={onCancel}
      />,
    );

    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: 'Cancel'}).click();

    expect(onCancel).toHaveBeenCalledTimes(2);
  });

  it('opens a new card from its column', async () => {
    const onClick = vi.fn<() => void>();
    await render(<AddCard onClick={onClick} />);

    await page.getByRole('button', {name: 'Add work item'}).click();

    expect(onClick).toHaveBeenCalledOnce();
  });
});
