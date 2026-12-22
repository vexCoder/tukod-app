import {useState} from 'react';
import {describe, expect, it, vi} from 'vite-plus/test';
import {page, userEvent} from 'vite-plus/test/browser';
import {render} from 'vitest-browser-react';
import {agentSession, boardColumn, boardTask} from '../../testing/records';
import {
  type BoardFilters as Filters,
  NO_FILTERS,
} from '../../utils/board/board';
import {BoardFilters} from './BoardFilters';

const at = new Date('2026-12-01T10:00:00');
const columns = [
  boardColumn('todo', 'unstarted', {name: 'To do'}),
  boardColumn('doing', 'started', {name: 'In progress'}),
  boardColumn('done', 'done', {name: 'Done'}),
];

/** TUK-1 to TUK-6: where each is, its type, and what it is up to. */
const tasks = [
  boardTask(1, {columnId: 'todo'}),
  boardTask(2, {columnId: 'todo', type: 'fix', cancelledAt: at}),
  boardTask(3, {
    columnId: 'doing',
    sessions: [agentSession('s3', 'working')],
  }),
  boardTask(4, {
    columnId: 'doing',
    type: 'docs',
    attention: {kind: 'question', message: 'Which scopes?', at},
  }),
  boardTask(5, {
    columnId: 'doing',
    sessions: [agentSession('s5', 'working')],
  }),
  boardTask(6, {columnId: 'done', approvedAt: at}),
];

/** The filters at `start`, kept as the board keeps them, telling `onValueChange` each change. */
async function mountFilters(start: Filters = NO_FILTERS) {
  const onValueChange = vi.fn<(value: Filters) => void>();
  function Board() {
    const [value, setValue] = useState(start);
    return (
      <BoardFilters
        columns={columns}
        tasks={tasks}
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
  it('offers the board’s columns, each with how many tasks are in it', async () => {
    await mountFilters();

    expect(await optionsOf('Columns')).toEqual([
      'To do2',
      'In progress3',
      'Done1',
    ]);
  });

  it('offers every type, each with how many tasks are of it', async () => {
    await mountFilters();

    expect(await optionsOf('Type')).toEqual([
      'feat4',
      'fix1',
      'chore0',
      'docs1',
      'refactor0',
      'test0',
    ]);
  });

  it('offers the statuses, each with how many tasks are in it', async () => {
    await mountFilters();

    expect(await optionsOf('Status')).toEqual([
      'Working2',
      'Needs you1',
      'Idle1',
      'Approved1',
      'Cancelled1',
    ]);
  });

  it('changes only the filter picked in', async () => {
    const value: Filters = {
      columns: ['doing'],
      types: ['fix'],
      statuses: ['idle'],
    };
    const {onValueChange} = await mountFilters(value);

    await page.getByRole('button', {name: /^Columns/}).click();
    await page.getByRole('option', {name: /^Done/}).click();
    await userEvent.keyboard('{Escape}');
    await page.getByRole('button', {name: /^Type/}).click();
    await page.getByRole('option', {name: /^docs/}).click();

    expect(onValueChange.mock.calls).toEqual([
      [{...value, columns: ['doing', 'done']}],
      [{...value, columns: ['doing', 'done'], types: ['fix', 'docs']}],
    ]);
  });

  it('keeps the statuses picked in the statuses’ order', async () => {
    const value: Filters = {...NO_FILTERS, statuses: ['cancelled', 'idle']};
    const {onValueChange} = await mountFilters(value);

    await page.getByRole('button', {name: /^Status/}).click();
    await page.getByRole('option', {name: /^Working/}).click();

    expect(onValueChange.mock.calls).toEqual([
      [{...value, statuses: ['working', 'idle', 'cancelled']}],
    ]);
  });
});
