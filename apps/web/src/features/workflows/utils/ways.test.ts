import {describe, expect, it} from 'vite-plus/test';
import {column, node, TYPES, wire, workflow} from '../testing/fixtures';
import {switchOf, waysOf, wiresLeft} from './ways';

const whole = workflow({
  columns: [
    column('todo', {name: 'To do'}),
    column('doing', {name: 'In progress', color: 'amber'}),
    column('done', {name: 'Done'}),
  ],
});
const ways = (type: string, config: Record<string, unknown> = {}) =>
  waysOf(node('n', type, config), whole, TYPES);

describe('waysOf', () => {
  it('has one way with no name out of an event or an action, and none out of a Block', () => {
    expect(ways('task_moved')).toEqual([{id: 'out'}]);
    expect(ways('send')).toEqual([{id: 'out'}]);
    expect(ways('refuse')).toEqual([]);
  });

  it('goes out of a check by yes, or else no', () => {
    expect(ways('work_items_done')).toEqual([
      {id: 'yes', label: 'yes'},
      {id: 'no', label: 'no', rest: true},
    ]);
  });

  it('goes out of Which column? by each column ticked, in the board’s order, then Else', () => {
    expect(ways('column_is', {columnIds: ['done', 'gone', 'doing']})).toEqual([
      {id: 'doing', label: 'In progress', color: 'amber'},
      {id: 'done', label: 'Done', color: 'gray'},
      {id: 'other', label: 'Else', rest: true, hint: 'Any other column: To do'},
    ]);
    expect(ways('column_is')).toEqual([
      {
        id: 'other',
        label: 'Else',
        rest: true,
        hint: 'Any other column: To do, In progress, Done',
      },
    ]);
  });

  it('says nothing of what goes out by Else once every choice is ticked', () => {
    expect(
      ways('column_is', {columnIds: ['todo', 'doing', 'done']}).at(-1),
    ).toEqual({id: 'other', label: 'Else', rest: true});
  });

  it('goes out of Which status? by each status ticked, all of them on a new one', () => {
    expect(ways('task_is').map(w => w.label)).toEqual([
      'Working',
      'Waiting',
      'Paused',
      'Idle',
      'Else',
    ]);
    expect(ways('task_is', {states: ['idle', 'waiting']})).toEqual([
      {id: 'waiting', label: 'Waiting'},
      {id: 'idle', label: 'Idle'},
      {
        id: 'other',
        label: 'Else',
        rest: true,
        hint: 'Any other status: Working, Paused',
      },
    ]);
  });

  it('has none for a node the catalog has no more', () => {
    expect(waysOf({type: 'start_requested', config: {}}, whole, TYPES)).toEqual(
      [],
    );
  });
});

describe('switchOf', () => {
  it('gives what a switch can go out by, a column with its colour, and nothing for another node', () => {
    expect(switchOf({type: 'column_is'}, whole.columns)).toEqual({
      noun: 'column',
      setting: 'columnIds',
      choices: [
        {id: 'todo', label: 'To do', color: 'gray'},
        {id: 'doing', label: 'In progress', color: 'amber'},
        {id: 'done', label: 'Done', color: 'gray'},
      ],
    });
    expect(switchOf({type: 'task_is'}, whole.columns)?.setting).toBe('states');
    expect(switchOf({type: 'moved_by'}, whole.columns)).toBeNull();
  });
});

describe('wiresLeft', () => {
  const wired = {
    ...whole,
    wires: [
      wire('into', 'moved', 'n'),
      wire('doing', 'n', 'a', 'doing'),
      wire('done', 'n', 'b', 'done'),
      wire('other', 'n', 'c', 'other'),
      wire('elsewhere', 'm', 'c', 'done'),
    ],
  };

  it('drops only the wires out of the switch by a choice no longer ticked', () => {
    const set = node('n', 'column_is', {columnIds: ['doing']});

    expect(wiresLeft(set, wired).map(w => w.id)).toEqual([
      'into',
      'doing',
      'other',
      'elsewhere',
    ]);
  });

  it('keeps every wire of a node that is no switch', () => {
    expect(wiresLeft(node('n', 'has_label'), wired)).toEqual(wired.wires);
  });
});
