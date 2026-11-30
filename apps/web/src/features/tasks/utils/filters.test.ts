import {describe, expect, it} from 'vite-plus/test';
import {filterTasks, NO_FILTERS, statusOptions, typeOptions} from './filters';

const TASKS = [
  {id: 'a', type: 'feat', status: 'in_progress'},
  {id: 'b', type: 'fix', status: 'in_progress'},
  {id: 'c', type: 'feat', status: 'approved'},
  {id: 'd', type: 'docs', status: 'planning'},
] as const;

describe('filterTasks', () => {
  it('shows every task with nothing picked', () => {
    expect(filterTasks(TASKS, NO_FILTERS)).toEqual(TASKS);
  });

  it('shows the tasks of any type picked', () => {
    expect(
      filterTasks(TASKS, {types: ['feat', 'docs'], statuses: []}).map(
        t => t.id,
      ),
    ).toEqual(['a', 'c', 'd']);
  });

  it('shows the tasks in any status picked', () => {
    expect(
      filterTasks(TASKS, {types: [], statuses: ['approved', 'planning']}).map(
        t => t.id,
      ),
    ).toEqual(['c', 'd']);
  });

  it('shows only the tasks matching both when types and statuses are picked', () => {
    expect(
      filterTasks(TASKS, {types: ['feat'], statuses: ['in_progress']}).map(
        t => t.id,
      ),
    ).toEqual(['a']);
  });
});

describe('typeOptions', () => {
  it('offers every type in order, each with how many tasks are of it', () => {
    expect(typeOptions(TASKS)).toEqual([
      {value: 'feat', label: 'feat', count: 2},
      {value: 'fix', label: 'fix', count: 1},
      {value: 'chore', label: 'chore', count: 0},
      {value: 'docs', label: 'docs', count: 1},
      {value: 'refactor', label: 'refactor', count: 0},
      {value: 'test', label: 'test', count: 0},
    ]);
  });
});

describe('statusOptions', () => {
  it('offers every status in the list’s order, each with how many tasks are in it', () => {
    expect(statusOptions(TASKS)).toEqual([
      {value: 'in_progress', label: 'In progress', count: 2},
      {value: 'planning', label: 'Planning', count: 1},
      {value: 'done', label: 'Done', count: 0},
      {value: 'approved', label: 'Approved', count: 1},
      {value: 'cancelled', label: 'Cancelled', count: 0},
    ]);
  });
});
