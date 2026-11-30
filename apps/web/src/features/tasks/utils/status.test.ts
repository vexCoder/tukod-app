import {describe, expect, it} from 'vite-plus/test';
import {groupByStatus, isActive, nextKey, pageOf} from './status';

describe('isActive', () => {
  it('is a task being planned or worked on', () => {
    expect(isActive({status: 'planning'})).toBe(true);
    expect(isActive({status: 'in_progress'})).toBe(true);
    expect(isActive({status: 'done'})).toBe(false);
    expect(isActive({status: 'approved'})).toBe(false);
    expect(isActive({status: 'cancelled'})).toBe(false);
  });
});

describe('groupByStatus', () => {
  it('groups in progress, planning, done, approved, then cancelled, leaving out empty ones', () => {
    const groups = groupByStatus([
      {number: 1, status: 'approved'},
      {number: 2, status: 'cancelled'},
      {number: 3, status: 'planning'},
      {number: 4, status: 'in_progress'},
    ]);

    expect(groups.map(g => [g.status, g.title])).toEqual([
      ['in_progress', 'In progress'],
      ['planning', 'Planning'],
      ['approved', 'Approved'],
      ['cancelled', 'Cancelled'],
    ]);
  });

  it('lists each group’s newest task first', () => {
    const [group] = groupByStatus([
      {number: 9, status: 'in_progress'},
      {number: 12, status: 'in_progress'},
      {number: 3, status: 'in_progress'},
    ]);

    expect(group?.tasks.map(t => t.number)).toEqual([12, 9, 3]);
  });

  it('has no groups for no tasks', () => {
    expect(groupByStatus([])).toEqual([]);
  });
});

describe('pageOf', () => {
  it('opens a planned task at its plan, and any other at its board', () => {
    expect(pageOf({status: 'planning'})).toBe('plan');
    expect(pageOf({status: 'in_progress'})).toBe('board');
    expect(pageOf({status: 'done'})).toBe('board');
    expect(pageOf({status: 'approved'})).toBe('board');
    expect(pageOf({status: 'cancelled'})).toBe('board');
  });
});

describe('nextKey', () => {
  it('is one past the project’s highest task number', () => {
    expect(nextKey('TUK', [{number: 12}, {number: 3}, {number: 9}])).toBe(
      'TUK-13',
    );
  });

  it('is the first for a project with no tasks', () => {
    expect(nextKey('LHQ', [])).toBe('LHQ-1');
  });
});
