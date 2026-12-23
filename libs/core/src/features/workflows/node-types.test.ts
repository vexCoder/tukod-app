import {describe, expect, it} from 'vite-plus/test';
import {NODE_TYPES, portsOf} from './node-types';

const columns = [{id: 'todo'}, {id: 'doing'}, {id: 'done'}];

describe("a node's ways out", () => {
  it('are one for each column ticked in Which column?, in the order of the board, then other', () => {
    const ways = (columnIds: unknown) =>
      portsOf({type: 'column_is', config: {columnIds}}, columns);

    expect(ways(['done', 'todo'])).toEqual(['todo', 'done', 'other']);
    expect(ways(['gone', 'doing'])).toEqual(['doing', 'other']);
    expect(ways([])).toEqual(['other']);
    expect(ways(undefined)).toEqual(['other']);
  });

  it('are one for each status ticked in Which status?, then other', () => {
    const ways = (states: unknown) =>
      portsOf({type: 'task_is', config: {states}}, columns);

    expect(ways(['idle', 'working'])).toEqual(['working', 'idle', 'other']);
    expect(ways(NODE_TYPES.task_is.defaults.states)).toEqual([
      'working',
      'waiting',
      'paused',
      'idle',
      'other',
    ]);
    expect(ways(['stuck'])).toEqual(['other']);
  });

  it("are its type's for any other, and none for a type there is none of", () => {
    const ways = (type: string) => portsOf({type, config: {}}, columns);

    expect(ways('task_moved')).toEqual(['out']);
    expect(ways('moved_by')).toEqual(['yes', 'no']);
    expect(ways('send')).toEqual(['out']);
    expect(ways('refuse')).toEqual([]);
    expect(ways('run_command')).toEqual([]);
  });
});
