import {render} from 'vitest-browser-react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {rgb, styleOf} from '../../test-utils';
import {AddCard, NewCard, type NewCardValue} from './NewCard';

const MUTED = '#8a8b91';
const FAINT = '#5a5b61';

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
      goalIds: [],
      tagIds: ['t1'],
    });
  });

  it('shows its milestone with its number in mono before its title', async () => {
    await render(
      <NewCard
        number={7}
        milestones={[
          {id: '2', mark: 'M2', label: 'Sessions survive a restart'},
        ]}
        tags={[]}
        onAdd={() => {}}
        onCancel={() => {}}
      />,
    );

    await page.getByRole('button', {name: 'Milestone: none'}).click();
    await page
      .getByRole('menuitemradio', {name: 'M2 Sessions survive a restart'})
      .click();

    const picked = page.getByRole('button', {
      name: 'Milestone: M2 Sessions survive a restart',
    });
    await expect.element(picked).toBeVisible();
    const mark = picked.getByText('M2', {exact: true}).element();
    const title = picked
      .getByText('Sessions survive a restart', {exact: true})
      .element();
    expect(styleOf(mark).fontFamily).toContain('Iosevka');
    expect(styleOf(mark).fontSize).toBe('11px');
    expect(styleOf(mark).color).toBe(rgb(FAINT));
    expect(styleOf(title).color).toBe(rgb(MUTED));
    expect(mark.getBoundingClientRect().right).toBeLessThan(
      title.getBoundingClientRect().left,
    );
  });

  it('picks the goals it serves from its goals list', async () => {
    const onAdd = vi.fn<(card: NewCardValue) => void>();
    await render(
      <NewCard
        number={7}
        milestones={[]}
        goals={[
          {id: '1', mark: 'G1', label: 'People sign in with Google'},
          {id: '2', mark: 'G2', label: 'Tokens survive a restart'},
          {id: '3', mark: 'G3', label: 'Sign-out clears them'},
        ]}
        tags={[]}
        onAdd={onAdd}
        onCancel={() => {}}
      />,
    );

    await page.getByRole('textbox', {name: 'Title'}).fill('Store tokens');
    await page.getByRole('button', {name: 'Goals: none'}).click();
    await page
      .getByRole('menuitemcheckbox', {name: 'G3 Sign-out clears them'})
      .click();
    await page
      .getByRole('menuitemcheckbox', {name: 'G2 Tokens survive a restart'})
      .click();
    await userEvent.keyboard('{Escape}');
    await expect
      .element(page.getByRole('button', {name: 'Goals: G2, G3'}))
      .toBeVisible();
    await page.getByRole('button', {name: 'Add'}).click();

    expect(onAdd).toHaveBeenCalledWith({
      title: 'Store tokens',
      description: '',
      milestoneId: null,
      goalIds: ['2', '3'],
      tagIds: [],
    });
  });

  it('has no goals list when the task has no goals', async () => {
    await render(
      <NewCard
        number={7}
        milestones={[]}
        tags={[]}
        onAdd={() => {}}
        onCancel={() => {}}
      />,
    );

    await expect
      .element(page.getByRole('button', {name: 'Milestone: none'}))
      .toBeVisible();
    expect(page.getByRole('button', {name: /^Goals/}).elements()).toEqual([]);
  });

  it('closes only its tag list or milestone menu with Esc, then gives up with the next', async () => {
    const onCancel = vi.fn<() => void>();
    await render(
      <NewCard
        number={7}
        milestones={[{id: 'm1', label: 'Sessions survive a restart'}]}
        tags={[{id: 't1', label: 'auth'}]}
        onAdd={() => {}}
        onCancel={onCancel}
      />,
    );

    await page.getByRole('button', {name: 'Add a tag'}).click();
    await expect
      .element(page.getByRole('option', {name: 'auth'}))
      .toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect
      .element(page.getByRole('option', {name: 'auth'}))
      .not.toBeInTheDocument();
    await page.getByRole('button', {name: 'Milestone: none'}).click();
    await expect
      .element(
        page.getByRole('menuitemradio', {name: 'Sessions survive a restart'}),
      )
      .toBeVisible();
    await userEvent.keyboard('{Escape}');
    await expect
      .element(
        page.getByRole('menuitemradio', {name: 'Sessions survive a restart'}),
      )
      .not.toBeInTheDocument();
    // Give a wrongly heard Esc its tick to cancel the card.
    await new Promise(resolve => setTimeout(resolve, 50));
    expect(onCancel).not.toHaveBeenCalled();

    await page.getByRole('textbox', {name: 'Title'}).click();
    await userEvent.keyboard('{Escape}');

    await expect.poll(() => onCancel.mock.calls.length).toBe(1);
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
