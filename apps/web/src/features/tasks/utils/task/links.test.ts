import {describe, expect, it} from 'vite-plus/test';
import type {BoardTask} from '@/lib/api';
import {boardTask} from '../../testing/records';
import {asTag, startedEarly, taggable} from './links';

const COLUMNS = [
  {id: 'todo', name: 'To do', color: 'gray', category: 'unstarted'},
  {id: 'doing', name: 'In progress', color: 'amber', category: 'started'},
  {id: 'done', name: 'Done', color: 'green', category: 'done'},
] as const;

describe('asTag', () => {
  it('is in the colour of its column, gray in none', () => {
    const task = {key: 'TUK-9', title: 'Find accounts', columnId: 'done'};
    expect(asTag(task, COLUMNS)).toEqual({
      key: 'TUK-9',
      title: 'Find accounts',
      color: 'green',
    });
    expect(asTag({...task, columnId: null}, COLUMNS).color).toBe('gray');
    expect(asTag({...task, columnId: 'gone'}, COLUMNS).color).toBe('gray');
  });
});

describe('taggable', () => {
  it('is every task but this one, the open ones first, the newest first', () => {
    const tasks = [
      boardTask(1, {status: 'done'}),
      boardTask(2),
      boardTask(3, {status: 'in_progress'}),
      boardTask(4),
      boardTask(5, {status: 'archived'}),
    ];
    expect(taggable(tasks, COLUMNS, 'task-4').map(t => t.key)).toEqual([
      'TUK-3',
      'TUK-2',
      'TUK-5',
      'TUK-1',
    ]);
    expect(taggable(tasks, COLUMNS)[0]?.key).toBe('TUK-4');
  });
});

describe('startedEarly', () => {
  const [todo, doing, done] = COLUMNS;
  const needing = (needs: string[], more: Partial<BoardTask> = {}) =>
    boardTask(1, {needs, ...more});
  const others = [
    boardTask(2),
    boardTask(3, {status: 'in_progress'}),
    boardTask(4, {status: 'done'}),
    boardTask(5, {status: 'cancelled'}),
    boardTask(6),
  ];

  it('says which it needs that are not done yet', () => {
    expect(startedEarly(needing(['task-2', 'task-4']), doing, others)).toBe(
      'TUK-1 needs TUK-2 done first, and it isn’t yet.',
    );
    expect(
      startedEarly(needing(['task-2', 'task-3', 'task-6']), doing, others),
    ).toBe(
      'TUK-1 needs TUK-2, TUK-3 and TUK-6 done first, and they aren’t yet.',
    );
  });

  it('says nothing once they are over, or gone, or it needs none', () => {
    const over = needing(['task-4', 'task-5', 'task-99']);
    expect(startedEarly(over, doing, others)).toBeNull();
    expect(startedEarly(needing([]), doing, others)).toBeNull();
  });

  it('says nothing but as it starts', () => {
    const waiting = needing(['task-2']);
    expect(startedEarly(waiting, todo, others)).toBeNull();
    expect(startedEarly(waiting, done, others)).toBeNull();
    expect(startedEarly(waiting, undefined, others)).toBeNull();
    const started = needing(['task-2'], {status: 'in_progress'});
    expect(startedEarly(started, doing, others)).toBeNull();
  });
});
