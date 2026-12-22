import {describe, expect, it} from 'vite-plus/test';
import {typeOptions} from './filters';

const TASKS = [
  {type: 'feat'},
  {type: 'fix'},
  {type: 'feat'},
  {type: 'docs'},
] as const;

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
