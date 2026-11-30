import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import type {BoardWorkItem, Column, Milestone, Tag} from '@/lib/api';
import {
  type BoardFilters as Filters,
  type CardStatus,
  NO_FILTERS,
} from '../../utils/board/board';
import {BoardFilters} from './BoardFilters';

const columns = [
  {id: 'todo', name: 'Todo'},
  {id: 'doing', name: 'In progress'},
  {id: 'done', name: 'Done'},
] as Column[];
const tags = [
  {id: 'api', name: 'api'},
  {id: 'db', name: 'db'},
  {id: 'ui', name: 'ui'},
] as Tag[];
const milestones = [
  {id: 'm1', number: 1, title: 'Sign-in works'},
  {id: 'm2', number: 2, title: 'Sessions survive a restart'},
] as Milestone[];

/** W1 to W4: where each is, its tags and its milestone. */
const items = [
  {number: 1, columnId: 'todo', tagIds: ['api', 'db'], milestoneId: 'm1'},
  {number: 2, columnId: 'todo', tagIds: ['api'], milestoneId: null},
  {number: 3, columnId: 'doing', tagIds: ['db'], milestoneId: 'm1'},
  {number: 4, columnId: 'done', tagIds: [], milestoneId: null},
] as BoardWorkItem[];

const statuses = new Map<number, CardStatus>([
  [1, 'working'],
  [2, 'failed'],
  [3, 'working'],
  [4, 'idle'],
]);

/** The filters at `start`, kept as the board keeps them, telling `onValueChange` each change. */
async function mountFilters(start: Filters = NO_FILTERS) {
  const onValueChange = vi.fn<(value: Filters) => void>();
  function Board() {
    const [value, setValue] = useState(start);
    return (
      <BoardFilters
        columns={columns}
        tags={tags}
        milestones={milestones}
        items={items}
        statuses={statuses}
        value={value}
        onValueChange={next => {
          onValueChange(next);
          setValue(next);
        }}
      />
    );
  }
  await render(<Board />);
  return {onValueChange};
}

/** Opens a filter and reads its options: each label with its count. */
async function optionsOf(name: string) {
  await page.getByRole('button', {name: new RegExp(`^${name}`)}).click();
  await expect.element(page.getByRole('option').first()).toBeVisible();
  return page
    .getByRole('option')
    .elements()
    .map(option => option.textContent);
}

describe('BoardFilters', () => {
  it('offers the project’s tags, each with how many work items have it', async () => {
    await mountFilters();

    expect(await optionsOf('Tags')).toEqual(['api2', 'db2', 'ui0']);
  });

  it('offers the board’s columns, each with how many work items are in it', async () => {
    await mountFilters();

    expect(await optionsOf('Columns')).toEqual([
      'Todo2',
      'In progress1',
      'Done1',
    ]);
  });

  it('offers the milestones by number and title, then No milestone, each with its count', async () => {
    await mountFilters();

    expect(await optionsOf('Milestone')).toEqual([
      'M1 Sign-in works2',
      'M2 Sessions survive a restart0',
      'No milestone2',
    ]);
  });

  it('offers the statuses, each with how many work items are in it', async () => {
    await mountFilters();

    expect(await optionsOf('Status')).toEqual([
      'Working2',
      'Needs you0',
      'Failed1',
      'Idle1',
    ]);
  });

  it('changes only the filter picked in', async () => {
    const value: Filters = {
      ...NO_FILTERS,
      columns: ['doing'],
      milestones: ['none'],
    };
    const {onValueChange} = await mountFilters(value);

    await page.getByRole('button', {name: /^Tags/}).click();
    await page.getByRole('option', {name: 'db'}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: /^Milestone/}).click();
    await page.getByRole('option', {name: /^M2/}).click();

    expect(onValueChange.mock.calls).toEqual([
      [{...value, tags: ['db']}],
      [{...value, tags: ['db'], milestones: ['none', 'm2']}],
    ]);
  });

  it('keeps the statuses picked in the statuses’ order', async () => {
    const value: Filters = {...NO_FILTERS, statuses: ['idle', 'failed']};
    const {onValueChange} = await mountFilters(value);

    await page.getByRole('button', {name: /^Status/}).click();
    await page.getByRole('option', {name: /^Working/}).click();

    expect(onValueChange.mock.calls).toEqual([
      [{...value, statuses: ['working', 'failed', 'idle']}],
    ]);
  });
});
